import { jeton } from "./auth";
import { enTetesComme } from "./commeCompte";
import { MESSAGE_INJOIGNABLE } from "./erreurReseau";

// Client de l'API Régie. Le jeton Keycloak est ajouté à chaque appel.
// "/api" est ajouté s'il manque : NEXT_PUBLIC_API_URL peut être l'URL du domaine seule.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3003/api")
  .replace(/\/+$/, "")
  .replace(/(?<!\/api)$/, "/api");

// Sans réponse du serveur (status 0) ou réponse du proxy sans message (502 à 504) : MESSAGE_INJOIGNABLE
export class ErreurApi extends Error {
  constructor(public status: number, public corps: { error?: string; message?: string; email?: string; champs?: { chemin: string; message: string }[] }) {
    super(corps.message ?? corps.error ?? (status === 0 || (status >= 502 && status <= 504) ? MESSAGE_INJOIGNABLE : `Erreur ${status}`));
  }
}

/** fetch vers l'API : sans réponse du serveur, une ErreurApi au message clair plutôt que « Failed to fetch ». */
async function appeler(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    // Requête annulée exprès (page quittée, filtre changé) : laissée telle quelle
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ErreurApi(0, { error: "SERVEUR_INJOIGNABLE", message: MESSAGE_INJOIGNABLE });
  }
}

export async function api<T>(chemin: string, options: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = options;
  const t = await jeton();
  const res = await appeler(`${API_URL}${chemin}`, {
    ...init,
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
      // Salarié connecté à la place d'un compte client : l'API répond comme à ce client
      ...enTetesComme(),
      ...init.headers,
    },
    body: json !== undefined ? JSON.stringify(json) : init.body,
  });
  if (res.status === 204) return undefined as T;
  const corps = await res.json().catch(() => ({}));
  if (!res.ok) throw new ErreurApi(res.status, corps);
  return corps as T;
}

/** Télécharge un fichier de l'API (export CSV) avec le jeton : un simple lien ne l'enverrait pas. */
export async function telecharger(chemin: string) {
  const t = await jeton();
  const res = await appeler(`${API_URL}${chemin}`, { headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...enTetesComme() } });
  if (!res.ok) throw new ErreurApi(res.status, await res.json().catch(() => ({})));
  const nom = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "export.csv";
  const url = URL.createObjectURL(await res.blob());
  const lien = Object.assign(document.createElement("a"), { href: url, download: nom });
  lien.click();
  URL.revokeObjectURL(url);
}

/**
 * Envoie un fichier tel quel (corps binaire) avec le jeton, en suivant la progression : dépôt du zip d'un événement
 * booth sur mesure (jusqu'à 100 Mo). XMLHttpRequest plutôt que fetch, qui ne donne pas la progression de l'envoi.
 */
export async function envoyerFichier<T>(chemin: string, fichier: File, options: { type: string; entetes?: Record<string, string>; onProgression?: (fraction: number) => void }): Promise<T> {
  const t = await jeton();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${chemin}`);
    xhr.setRequestHeader("Content-Type", options.type);
    if (t) xhr.setRequestHeader("Authorization", `Bearer ${t}`);
    for (const [cle, valeur] of Object.entries(enTetesComme())) xhr.setRequestHeader(cle, valeur);
    for (const [cle, valeur] of Object.entries(options.entetes ?? {})) xhr.setRequestHeader(cle, valeur);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) options.onProgression?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let corps: ErreurApi["corps"] = {};
      try {
        corps = JSON.parse(xhr.responseText);
      } catch {
        // Réponse sans JSON (proxy) : message par défaut ci-dessous
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(corps as T);
      if (xhr.status === 413 && !corps.message) corps = { error: "TROP_GROS", message: "Fichier trop gros pour le serveur." };
      reject(new ErreurApi(xhr.status, corps));
    };
    xhr.onerror = () => reject(new ErreurApi(0, { message: "Envoi interrompu : vérifiez la connexion et réessayez." }));
    xhr.send(fichier);
  });
}

/** Query string à partir d'un objet (valeurs vides ignorées, tableaux joints par des virgules). */
export function qs(params: Record<string, string | number | (string | number)[] | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

// ─── Types (miroir des réponses de l'API) ───────────────────

export interface RefValeur {
  id: number;
  categorie: string;
  code: string;
  libelle: string;
  ordre: number;
  actif: boolean;
  parentId: number | null;
}

export interface Referentiel {
  listes: Record<string, RefValeur[]>;
  gammes: { id: number; code: string; libelle: string; actif: boolean }[];
  typesModule: { id: number; code: string; libelle: string; actif: boolean }[];
  commerciaux: { id: number; nom: string; prenom: string }[];
}

export interface Kpis {
  caTtcCents: number;
  caHtCents: number;
  nbVentes: number;
  panierMoyenCents: number;
  rembourseTtcCents: number;
  nbRefusees: number;
  nbAnnulees: number;
  tauxRefus: number;
  // Schéma 1.1 des bornes
  nbExpirees?: number;
  nbOffertes?: number;
  nbGratuites?: number;
  tiragesNonFactures?: number;
  nbIncertaines?: number;
  caIncertainTtcCents?: number;
  lieuxAvecVentes: number;
  /** Ventes des cartes de test sur la période : hors chiffres ci-dessus */
  tests?: { nbVentes: number; caTtcCents: number };
  /** Privatisations commencées dans la période : à part de caTtcCents (ventes d'impression), comprises dans caTotal* */
  privatisations?: { nb: number; nbOffertes: number; caTtcCents: number; caHtCents: number };
  caTotalTtcCents?: number;
  caTotalHtCents?: number;
  // Activité photo (séances) : prises = arrivées au paiement, achetées = avec une vraie vente
  photosPrises: number;
  /** parcours : photos vraiment prises (parcours invité) ; paiement : séances arrivées au paiement */
  sourcePhotosPrises?: "parcours" | "paiement";
  photosAchetees: number;
  impressionsPayantes: number;
  versionsNumeriques: number;
  tauxConversion: number;
  panierPhotoTtcCents: number;
  panierPhotoHtCents: number;
}

export interface Comparaisons {
  courant: Kpis;
  precedente: Kpis & { du: string; au: string };
  n1: Kpis & { du: string; au: string };
}

export interface PointSerie {
  periode: string;
  caTtcCents: number;
  caHtCents?: number;
  nbVentes: number;
  /** Privatisations de la période (comptées le jour de leur début), à part des ventes */
  privatisationTtcCents?: number;
  privatisationHtCents?: number;
  nbPrivatisations?: number;
  /** Dont offertes (0 €) : dessinées en bande sur la courbe, pas en barre */
  nbPrivatisationsOffertes?: number;
}

/** Privatisation offerte qui touche la période affichée, de son début à sa fin */
export interface PrivatisationOfferte {
  id: number;
  lieuId: number;
  lieu: string;
  libelle: string;
  du: string;
  au: string;
}

export interface Privatisation {
  id: number;
  lieuId: number;
  libelle: string;
  debut: string;
  fin: string;
  offerte: boolean;
  montantHtCents: number;
  /** 2000 = 20 % */
  tauxTvaBp: number;
  montantTtcCents: number;
  papierInclus: boolean;
  note: string | null;
  auteur: { prenom: string; nom: string; photoUrl: string | null } | null;
  createdAt: string;
}

/** Une journée du récap jour par jour (tableau de bord et fiche lieu, sur plus d'un jour) */
export interface RecapJour {
  jour: string;
  /** Fiche lieu : faux pour un jour de fermeture où il s'est quand même passé quelque chose */
  ouvert: boolean;
  caTtcCents: number;
  caHtCents: number;
  /** Ventes d'impression + privatisations */
  caTotalTtcCents: number;
  caTotalHtCents: number;
  nbPrivatisations: number;
  nbVentes: number;
  impressionsPayantes: number;
  photosPrises: number;
  sourcePhotosPrises: "parcours" | "paiement";
  photosAchetees: number;
  tauxConversion: number;
}

export interface StatsGlobales {
  periode: { du: string; au: string };
  /** Du plus récent au plus ancien ; vide sur une seule journée */
  recapJours?: RecapJour[];
  granularite: Granularite;
  kpis: Comparaisons;
  serie: PointSerie[];
  serieN1: PointSerie[];
  privatisationsOffertes?: PrivatisationOfferte[];
  classement: {
    lieuId: number;
    enseigne: string;
    ville: string | null;
    typeLieu: string;
    caTtcCents: number;
    caHtCents: number;
    nbVentes: number;
    joursAvecVente: number;
    caParJourVenteCents: number;
    privatisationTtcCents?: number;
    privatisationHtCents?: number;
    nbPrivatisations?: number;
    caTotalTtcCents?: number;
    caTotalHtCents?: number;
  }[];
  /** CA par heure de la journée sur la période */
  parHeure: { heure: number; caTtcCents: number; caHtCents: number; nbVentes: number }[];
  dernieresVentes: {
    id: string;
    horodatage: string;
    montantTtcCents: number;
    montantHtCents: number;
    produitCode: string;
    produitLibelle: string | null;
    nbTirages: number;
    moyenPaiement: string;
    lieuId: number;
    lieu: string;
    borne: string;
    /** Vignette de la séance (medias.view), null sans photo reçue de PikCloud */
    photoUrl: string | null;
    /** Sans photo : pourquoi (borne qui n'envoie pas ses photos, photo pas encore reçue…) */
    raisonSansPhoto?: string | null;
    /** Événement booth : photoUrl est la vignette chez Booth (404 possible, la raison s'affiche alors) */
    photoBooth?: boolean;
  }[];
  /** Réservé admin : commissions des périodes calculées comprises dans la période */
  commissions: { montantCents: number; nbPeriodes: number; nbAValider: number } | null;
  parc: {
    bornesAffectees: number;
    actives: number;
    bornesNonAffectees: number;
    inactives: { borneId: number; identifiant: string; lieuId: number; lieu: string; derniereVente: string | null; dernierHeartbeat: string | null }[];
  };
}

export interface StatsLieu {
  periode: { du: string; au: string };
  /** Jours d'ouverture de la période, du plus récent au plus ancien ; vide sur une seule journée */
  recapJours?: RecapJour[];
  /** Les 10 dernières ventes du lieu sur la période (retour de Sébastien du 16/11) */
  dernieresVentes: StatsGlobales["dernieresVentes"];
  granularite: Granularite;
  interventions: { jour: string; motif: string; borne: string }[];
  kpis: Comparaisons;
  serie: PointSerie[];
  privatisationsOffertes?: PrivatisationOfferte[];
  heatmap: { jourSemaine: number; heure: number; nbVentes: number; caTtcCents: number }[];
  joursSemaine: { jourSemaine: number; caTtcCents: number; nbVentes: number; joursAvecVente: number; caMoyenCents: number }[];
  meilleuresDates: { jour: string; caTtcCents: number; nbVentes: number }[];
  moyensPaiement: { moyen: string; caTtcCents: number; nbVentes: number; nbRefusees: number }[];
  modulesPaiement: { libelle: string; caTtcCents: number; nbVentes: number; nbRefusees: number }[];
  formules: { code: string; nbTirages?: number; montantCents?: number; libelle: string | null; nbVentes: number; caTtcCents: number }[];
  montants: { montantCents: number; nbVentes: number }[];
  bornes: {
    borneId: number;
    identifiant: string;
    gamme: string;
    debut: string;
    fin: string | null;
    dernierHeartbeat: string | null;
    derniereVente: string | null;
    heartbeatsRecus: number;
    papierRestant: number | null;
    papierLe: string | null;
    disponibilite: {
      minutesAttendues: number;
      minutesEnLigne: number;
      taux: number | null;
      coupures: number;
      plusLongueCoupureMin: number;
      pannes: number;
      minutesPanne: number;
    };
  }[];
}

export type Granularite = "jour" | "semaine" | "mois" | "annee";

export interface LieuListe {
  id: number;
  enseigne: string;
  raisonSociale: string;
  ville: string | null;
  codePostal: string | null;
  /** Calculé depuis le code postal : 22, 2A, 974… */
  departement: string | null;
  statut: string;
  parc: Parc;
  saisonnalite: string;
  typeLieu: { libelle: string };
  antenne: { id: number; libelle: string } | null;
  commercial: { nom: string; prenom: string } | null;
  bornes: { id: number; identifiant: string; dernierHeartbeat: string | null; derniereVente: string | null; gamme: { id: number; libelle: string } }[];
  ca30jCents: number | null; // null : rôle sans accès au CA
  ventes30j: number | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface LieuFiche {
  id: number;
  /** Accès (HTML simple nettoyé par l'API) : où sont les clés, quand joindre les contacts */
  localisationCles?: string | null;
  disponibiliteContacts?: string | null;
  /** Zone de vacances scolaires d'après le code postal */
  zoneScolaire?: "A" | "B" | "C" | "CORSE" | null;
  statut: string;
  parc: Parc;
  papierSurPlace: boolean;
  raisonSociale: string;
  enseigne: string;
  siret: string | null;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
  latitude: string | null;
  longitude: string | null;
  typeLieuId: number;
  sousTypeId: number | null;
  standingId: number | null;
  antenneId: number | null;
  saisonnalite: "ANNUEL" | "SAISONNIER";
  capaciteAccueil: number | null;
  frequentationJour: number | null;
  frequentationSemaine: number | null;
  zoneGeoId: number | null;
  tailleCommuneId: number | null;
  concurrencePhoto: boolean | null;
  concurrencePhotoNotes: string | null;
  concurrentEnPlace?: boolean | null;
  concurrentId?: number | null;
  concurrentNom?: string | null;
  concurrent?: { id: number; nom: string; typeMateriel: "CABINE" | "BORNE" } | null;
  interieurExterieur: "INTERIEUR" | "EXTERIEUR" | "MIXTE" | null;
  emplacementZoneId: number | null;
  visibilite: number | null;
  eclairageId: number | null;
  dateSignature: string | null;
  dateInstallation: string | null;
  dureeContratMois: number | null;
  commercialId: number | null;
  origineLeadId: number | null;
  notes: string | null;
  typeLieu: RefValeur;
  sousType: RefValeur | null;
  standing: RefValeur | null;
  antenne: RefValeur | null;
  zoneGeo: RefValeur | null;
  tailleCommune: RefValeur | null;
  emplacementZone: RefValeur | null;
  eclairage: RefValeur | null;
  origineLead: RefValeur | null;
  commercial: { id: number; nom: string; prenom: string } | null;
  /** Entreprise cliente propriétaire (comptes clients de la Régie) */
  entreprise?: { id: number; nom: string } | null;
  clienteles: RefValeur[];
  contacts: { id: number; role: string; nom: string; prenom: string | null; email: string | null; telephone: string | null; commentaire: string | null }[];
  horaires: { id: number; jourSemaine: number; ouverture: string; fermeture: string }[];
  saisons: { id: number; libelle: string | null; debut: string; fin: string }[];
  fermetures: { id: number; debut: string; fin: string; motif: string | null }[];
  affectations: {
    id: number;
    debut: string;
    fin: string | null;
    borne: { id: number; identifiant: string; gamme: { libelle: string }; dernierHeartbeat: string | null };
  }[];
}

export interface BorneListe {
  id: number;
  identifiant: string;
  statut: string;
  gamme: { id: number; libelle: string };
  modules: { id: number; numeroSerie: string | null; type: { id: number; code: string; libelle: string } }[];
  lieuActuel: { id: number; enseigne: string; ville: string | null; parc: Parc } | null;
  /** Ventes reçues sans lieu (borne pas encore affectée à leur date) */
  ventesSansLieu: { nb: number; du: string; au: string } | null;
  affectationActuelle: { id: number; debut: string } | null;
  dernierHeartbeat: string | null;
  derniereVente: string | null;
  logicielVersion: string | null;
  enLigne: boolean;
  cleConfiguree: boolean;
  /** Dernier niveau de papier remonté par la borne */
  papier: { restant: number; le: string } | null;
}

/** Parc Selfizee, ou parc d'un client en location financière */
export type Parc = "SELFIZEE" | "CLIENT" | "TEST";

export interface ErreurImport {
  id: string;
  code: string;
  message: string;
  transactionIdModule: string | null;
  statut: string;
  createdAt: string;
  payload: unknown;
  import: { id: string; borneIdentifiant: string | null; recuLe: string; type: string; ipSource: string | null };
  /** Lieu actuel de la borne */
  lieu: { id: number; enseigne: string } | null;
}

// ─── Commissions ────────────────────────────────────────────

export type ModeleCommission = "AUCUNE" | "POURCENTAGE" | "POURCENTAGE_APRES_SEUIL" | "PALIERS" | "FORFAIT";
export type StatutReversement = "A_CALCULER" | "CALCULE" | "VALIDE" | "FACTURE_PAR_LIEU" | "AUTOFACTURE" | "PAYE";

export interface Contrat {
  id: number;
  version: number;
  dateEffet: string;
  dateFin: string | null;
  modele: ModeleCommission;
  base: "TTC" | "HT";
  netRemboursements: boolean;
  periodicite: "MOIS" | "TRIMESTRE" | "SAISON" | "ANNEE";
  tauxBp: number | null;
  seuilCents: number | null;
  seuilMode: "AU_DELA" | "DES_ATTEINTE" | null;
  seuilCumul: "PAR_PERIODE" | "CUMULE" | null;
  forfaitCents: number | null;
  minimumGarantiCents: number | null;
  paliersMode: "MARGINAL" | "GLOBAL" | null;
  paliers: { depuisCents: number; tauxBp: number }[];
  motifAvenant: string | null;
  description: string;
  creePar: { nom: string; prenom: string } | null;
  createdAt: string;
  _count: { reversements: number };
}

export interface LigneCalcul {
  libelle: string;
  baseCents?: number;
  tauxBp?: number;
  montantCents: number;
}

export interface Reversement {
  id: number;
  lieuId: number;
  periodeDebut: string;
  periodeFin: string;
  periode?: string;
  statut: StatutReversement;
  caTtcCents: number;
  caHtCents: number;
  rembourseCents: number;
  baseCalculCents: number;
  commissionCalculeeCents: number;
  ajustementsCents: number;
  montantAReverserCents: number;
  numeroFacture: string | null;
  calculeLe: string | null;
  valideLe: string | null;
  factureLe: string | null;
  payeLe: string | null;
  exporteComptaLe: string | null;
  envoyeLe: string | null;
  detailCalcul: {
    periode: string;
    contrat: string;
    versionContrat: number;
    nbVentes: number;
    cumulAvantCents: number | null;
    minimumApplique: boolean;
    lignes: LigneCalcul[];
  } | null;
  lieu?: { id: number; enseigne: string; ville: string | null };
}

export interface ReleveReversement extends Reversement {
  lieu: { id: number; enseigne: string; ville: string | null; raisonSociale: string; siret: string | null; adresse: string | null; codePostal: string | null };
  contrat: { version: number; dateEffet: string };
  ajustements: { id: number; montantCents: number; motif: string; createdAt: string; user: { nom: string; prenom: string } }[];
  ventesParJour: { jour: string; nbVentes: number; caTtcCents: number; rembourseTtcCents: number }[];
  /** Admin seulement */
  destinatairesParDefaut?: string[];
  contactsEmail?: { role: string; nom: string; prenom: string | null; email: string }[];
}

export interface CommissionsLieu {
  contrats: Contrat[];
  enCours:
    | null
    | { contratId: number; periode: null; horsSaison: true }
    | {
        contratId: number;
        periode: { debut: string; fin: string; libelle: string };
        caTtcCents: number;
        baseCalculCents: number;
        commissionEstimeeCents: number;
        seuil: { seuilCents: number; atteintCents: number; cumule: boolean } | null;
        minimumGarantiCents: number | null;
      };
  reversements: Reversement[];
}

// ─── Alertes ────────────────────────────────────────────────

export type NiveauAlerte = "INFO" | "WARNING" | "CRITIQUE";
export type StatutAlerte = "NOUVELLE" | "PRISE_EN_CHARGE" | "RESOLUE" | "IGNOREE";

export interface Alerte {
  id: number;
  type: string;
  libelleType: string;
  niveau: NiveauAlerte;
  statut: StatutAlerte;
  message: string;
  detecteeLe: string;
  resolueLe: string | null;
  commentaire: string | null;
  lieu: { id: number; enseigne: string } | null;
  borne: { id: number; identifiant: string } | null;
  assignee: { id: number; nom: string; prenom: string } | null;
}

export interface RegleAlerte {
  type: string;
  libelle: string;
  actif: boolean;
  niveau: NiveauAlerte;
  parametres: Record<string, number>;
  defaut: { niveau: NiveauAlerte; parametres: Record<string, number> };
}

// ─── Coûts, interventions, rentabilité ──────────────────────

export type CategorieCout = "CONSOMMABLES" | "DEPLACEMENT" | "INTERVENTION" | "PIECE" | "AUTRE";

export interface Cout {
  id: number;
  date: string;
  categorie: CategorieCout;
  montantCents: number;
  libelle: string | null;
  intervention: { id: number; motif: string } | null;
}

export interface Intervention {
  id: number;
  date: string;
  motif: string;
  compteRendu: string | null;
  enPanneDepuis: string | null;
  resolueLe: string | null;
  technicien: { id: number; nom: string; prenom: string } | null;
  coutCents: number;
}

export interface Rentabilite {
  caTtcCents: number;
  caHtCents: number;
  nbVentes: number;
  commissionsCents: number;
  coutsCents: number;
  coutsParCategorie: Partial<Record<CategorieCout, number>>;
  amortissementCents: number;
  margeNetteCents: number;
}

export interface RetourInvestissement {
  coutAchatCents: number;
  depuis: string;
  cumulMargeCents: number;
  partRemboursee: number;
  dateRetour: string | null;
  margeMensuelleCents: number | null;
  moisRestants: number | null;
  mois: { mois: string; margeCents: number; cumulCents: number }[];
}

export interface BorneDetail {
  id: number;
  identifiant: string;
  statut: string;
  gamme: { id: number; libelle: string };
  modules: { id: number; numeroSerie: string | null; identifiantPrestataire: string | null; installeLe: string | null; retireLe: string | null; type: { id: number; libelle: string } }[];
  affectations: { id: number; debut: string; fin: string | null; lieu: { id: number; enseigne: string; ville: string | null; dateInstallation: string | null } }[];
  dernierHeartbeat: string | null;
  derniereVente: string | null;
  logicielVersion: string | null;
  cleConfiguree: boolean;
  nonAffectees: number;
  ventesSansLieu: { nb: number; du: string; au: string } | null;
}

// ─── Rapprochement monétique ───

export interface ColonnesReleve {
  date?: number;
  heure?: number | null;
  montant?: number;
  reference?: number | null;
  terminal?: number;
}

export interface ApercuReleve {
  separateur: string;
  entetes: string[];
  exemples: string[][];
  nbLignes: number;
  colonnes: ColonnesReleve;
}

export interface ReleveResume {
  id: number;
  fournisseur: string;
  fichierNom: string;
  periodeDebut: string;
  periodeFin: string;
  importeLe: string;
  lignes: number;
  montantCents: number;
  rapprochees: number;
  ecarts: number;
  nonRapprochees: number;
}

type BorneRapprochement = { id: number; identifiant: string; lieu: { id: number; enseigne: string } | null } | null;

export interface RapportReleve {
  releve: { id: number; fournisseur: string; fichierNom: string; periodeDebut: string; periodeFin: string; importeLe: string };
  synthese: {
    lignes: number;
    montantCents: number;
    rapprochees: number;
    ecarts: number;
    ecartCents: number;
    nonRemontees: number;
    nonRemonteesCents: number;
    nonEncaissees: number;
    nonEncaisseesCents: number;
    nonEncaisseesIncertaines?: number;
    terminauxInconnus: { terminal: string; lignes: number; montantCents: number }[];
  };
  parTerminal: {
    terminal: string;
    borne: BorneRapprochement;
    lignes: number;
    montantCents: number;
    rapprochees: number;
    ecarts: number;
    ecartCents: number;
    nonRemontees: number;
    nonRemonteesCents: number;
    nonEncaissees: number;
    nonEncaisseesCents: number;
  }[];
  ecarts: { id: string; terminal: string; borne: BorneRapprochement; horodatage: string; montantCents: number; reference: string | null; vente: { id: string; horodatage: string; montantCents: number; transactionId: string } }[];
  nonRemontees: { id: string; terminal: string; borne: BorneRapprochement; horodatage: string; montantCents: number; reference: string | null }[];
  nonEncaissees: { id: string; terminal: string; borne: BorneRapprochement; lieu: { id: number; enseigne: string } | null; horodatage: string; montantCents: number; transactionId: string; incertain?: boolean }[];
  tronque: boolean;
  import?: { lignes: number; doublons: number; rejetees: number; erreurs: { ligne: number; message: string }[]; alertes: number };
  nouveaux?: number;
}

// ─── Prévisions ───

export interface PrevisionResume {
  du: string;
  au: string;
  realiseCents: number;
  restantCents: number;
  totalCents: number;
  basseCents: number;
  hauteCents: number;
  joursOuvertsRestants: number;
  fiable: boolean;
  correctionSaisonniere: number | null;
  arretDepuis: string | null;
}

export interface JourPrevision {
  jour: string;
  realiseCents: number | null;
  prevuCents: number;
  /** Correction calendrier / météo appliquée à la prévision du jour */
  correction?: { facteur: number; raisons: string[] };
}

export type Atteinte =
  | { statut: "ATTEINT"; jour: string }
  | { statut: "PREVU"; jour: string }
  | { statut: "NON_ATTEINT"; manqueCents: number };

export interface PrevisionLieu {
  /** null : moins d'une semaine d'activité, pas encore de projection */
  mois: (PrevisionResume & { jours: (JourPrevision & { ouvert: boolean })[] }) | null;
  premiereVente?: string | null;
  /** Part HT des ventes réelles, pour afficher la prévision en HT */
  ratioHt?: number;
  commission: {
    periode: { debut: string; fin: string; libelle: string };
    base: "TTC" | "HT";
    seuilCumule: boolean;
    commissionActuelleCents: number;
    commissionPrevueCents: number;
    commissionBasseCents: number;
    commissionHauteCents: number;
    seuils: { libelle: string; montantCents: number; atteinte: Atteinte }[];
    prevision: PrevisionResume;
  } | null;
}

export interface PrevisionGlobale {
  ratioHt?: number;
  du: string;
  au: string;
  realiseCents: number;
  restantCents: number;
  totalCents: number;
  basseCents: number;
  hauteCents: number;
  n1Cents: number;
  precedentCents: number;
  lieuxPeuFiables: number;
  jours: JourPrevision[];
  lieux: (PrevisionResume & { id: number; enseigne: string; ville: string | null })[];
}

// ─── Calendrier, météo et journal d'événements ───

export interface EffetContexte {
  effet: number | null;
  n: number;
}

export interface EffetsContexte {
  jours: number;
  feries: EffetContexte;
  vacances: EffetContexte;
  pluie: EffetContexte;
  temperatures: (EffetContexte & { tranche: string })[];
}

export interface JourContexte {
  jour: string;
  ferie: string | null;
  vacances: string | null;
  meteo: { tempMax: number | null; precipitationMm: number | null; codeWmo: number | null; prevision: boolean } | null;
  temps: string | null;
}

export interface ContexteLieu {
  du: string;
  au: string;
  zoneScolaire: "A" | "B" | "C" | "CORSE" | null;
  geolocalise: boolean;
  effets: EffetsContexte;
  jours: JourContexte[];
  /** Temps forts du calendrier marketing sur la plage */
  marketing?: OccurrenceMarketing[];
}

export interface OccurrenceMarketing {
  id: number;
  nom: string;
  du: string;
  au: string;
  annuel: boolean;
}

export interface EvenementMarketing {
  id: number;
  nom: string;
  debut: string;
  fin: string;
  annuel: boolean;
}

export interface ContexteSegments {
  du: string;
  au: string;
  ensemble: EffetsContexte & { libelle: string; lieux: number };
  typesLieu: (EffetsContexte & { libelle: string; lieux: number })[];
}

export interface PeriodeImpact {
  jours: number;
  caParJourCents: number;
  ventesParJour: number;
  panierMoyenCents: number;
}

export type ImpactEvenement =
  | { type: "PONCTUEL"; caCents: number; habituelCents: number; effet: number | null }
  | { type: "DURABLE"; avant: PeriodeImpact; apres: PeriodeImpact; effetCa: number | null; effetVentes: number | null; effetPanier: number | null }
  | { type: "EN_COURS"; joursObserves: number }
  | { type: "A_VENIR" };

export interface EvenementLieu {
  id: number;
  type: { id: number; code: string; libelle: string };
  libelle: string;
  debut: string;
  fin: string | null;
  /** Qui l'a saisi (null avant le 10/11/2026) */
  auteur?: { prenom: string; nom: string; photoUrl: string | null } | null;
  impact: ImpactEvenement | null;
}

// ─── Prospects ───

export interface EstimationProspect {
  caJourOuvertCents: number;
  basseCents: number;
  hauteCents: number;
  score: number;
  classe: "A" | "B" | "C" | "D";
  confiance: "FORTE" | "MOYENNE" | "FAIBLE";
  similariteMoyenne: number;
  voisins: { id: number | null; enseigne: string; caJourOuvertCents: number; similarite: number; communs: string[]; differences: string[] }[];
}

export interface Prospect {
  id: number;
  enseigne: string;
  ville: string | null;
  typeLieu: string;
  completude: { taux: number; manquants: string[] };
  joursOuvertsAn: number | null;
  caAnnuelCents: number | null;
  estimation: EstimationProspect | null;
  codePostal?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Concurrent déjà en place : oui, non, ou null (pas renseigné) */
  concurrentEnPlace?: boolean | null;
  /** Concurrent connu (id) ou nom saisi à la main (id null, matériel inconnu) */
  concurrent?: { id: number | null; nom: string; typeMateriel: "CABINE" | "BORNE" | null } | null;
}

export interface Concurrent {
  id: number;
  nom: string;
  typeMateriel: "CABINE" | "BORNE";
  siteWeb: string | null;
  notes: string | null;
  nbEmplacements: number;
  nbLieux: number;
}

export interface EmplacementConcurrent {
  id: number;
  nom: string;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
  latitude: number | null;
  longitude: number | null;
  concurrent: { id: number; nom: string; typeMateriel: "CABINE" | "BORNE" };
  /** Fiche prospect créée depuis cet emplacement */
  lieu?: { id: number; statut: string } | null;
  /** Catégorie du lieu (type de lieu : bar, boîte de nuit…), null = à catégoriser */
  typeLieu: { id: number; libelle: string } | null;
  /** Corrigée à la main : Google ne la remplace pas */
  categorieManuelle: boolean;
  /** Lieu retrouvé sur Google Places (googleVerifieLe sans googlePlaceId = introuvable) */
  googlePlaceId: string | null;
  googleNom: string | null;
  googleType: string | null;
  googleNote: number | null;
  googleNbAvis: number | null;
  googleUrl: string | null;
  googleVerifieLe: string | null;
}

export interface ListeProspects {
  references: number;
  precision: { ecartMedian: number; lieux: number } | null;
  prospects: Prospect[];
}

// ─── Ventes (recherche, remboursement) ───

export interface Vente {
  id: string;
  /** Vente refusée : famille de la cause envoyée par la borne (avenant ventes n° 5, voir lib/causesRefus) */
  causeRefus?: string | null;
  transactionIdModule: string;
  horodatage: string;
  montantTtcCents: number;
  montantHtCents?: number;
  /** Remboursé, en HT (bascule HT / TTC de la liste) */
  rembourseHtCents?: number;
  statut: string;
  moyenPaiement: string;
  referenceMonetique: string | null;
  encaissement: "CONFIRME" | "INCERTAIN" | null;
  gratuite: string | null;
  rembourseCents: number;
  borne: { id: number; identifiant: string };
  lieu: { id: number; enseigne: string } | null;
  typeModule: { libelle: string };
  /** 4 derniers chiffres de la carte (avenant ventes n° 2) */
  carteFin: string | null;
  pikcloudUuid: string | null;
  /** Adresse de la photo (null : pas de photo ou adresse des photos non réglée) */
  photoUrl: string | null;
  /** Sans photo : pourquoi (borne qui n'envoie pas ses photos, photo pas encore reçue…) */
  raisonSansPhoto?: string | null;
  /** Événement booth : photoUrl est la vignette chez Booth (404 possible, la raison s'affiche alors) */
  photoBooth?: boolean;
  /** Nom de la carte de test (Paramètres) : vente hors chiffres réels ; null pour une vraie vente */
  carteTest: string | null;
  /** Codes de remise utilisés pour la vente (envoyé avec elle ou utilisé pendant sa séance) */
  codesRemise?: string[];
}

/** Carte bancaire de test (Paramètres) et ce qui a été payé avec */
export interface CarteTest {
  id: number;
  derniersChiffres: string;
  nom: string;
  createdAt: string;
  creePar: { prenom: string; nom: string } | null;
  nbVentes: number;
  caTtcCents: number;
  derniereVente: string | null;
}

/** Récapitulatif d'une commande (GET /ventes/:id) */
export interface RecapVente extends Vente {
  /** Codes de remise de la vente et leur remise (id 0 : code inconnu de la Régie) */
  codesUtilises:{ id: number; code: string; remise: string }[];
  montantHtCents: number;
  /** Média de la séance (table medias, par photo_uuid) : null sans média ou sans le droit de voir les médias */
  media?: { uuid: string; vignette: string | null; video: boolean } | null;
  tauxTvaBp: number;
  referenceSequence: string | null;
  motif: string | null;
  produitCode: string;
  produitLibelle: string | null;
  nbTirages: number;
  borne: { id: number; identifiant: string; gamme: { libelle: string } };
  lieu: { id: number; enseigne: string; ville: string | null; parc: Parc } | null;
  module: { numeroSerie: string | null; identifiantPrestataire: string | null } | null;
  origine: { id: string; transactionIdModule: string } | null;
  remboursements: { id: string; horodatage: string; montantTtcCents: number; motif: string | null }[];
  seance: {
    code: string;
    paiements: { id: string; transactionIdModule: string; horodatage: string; statut: string; montantTtcCents: number; produitCode: string; produitLibelle: string | null; nbTirages: number; moyenPaiement: string }[];
  };
  parcours: { debut: string; fin: string; dureeS: number; issue: string; etapes: Record<string, string>; cadre: string | null; photos: number; tirages: number; evenement: string } | null;
  /** Temps au terminal de ce paiement (ms) et cause d'un refus (demande des bornes du 23/12/2026) ; null : rien reçu */
  terminal?: {
    presentationMs?: number | null;
    autorisationMs?: number | null;
    payerVerdictMs?: number | null;
    enregistrementMs?: number | null;
    cause: string | null;
    cote: "carte" | "nous" | "invite" | "autre" | null;
  } | null;
  photoUuid: string | null;
  /** Page souvenir de la séance (QR imprimé) ; null sans média relié ou sans le droit de voir les médias */
  pageSouvenir?: string | null;
  /** Événement booth : la photo est chez Booth (docs/photos-booth-dans-regie.md de l'API) */
  photoBooth?: boolean;
  /** Page de la photo chez Booth (« Voir chez Booth ») */
  lienBooth?: string | null;
  /** Événement booth : le fichier d'origine peut être téléchargé (GET /ventes/:id/photo-booth, relayé depuis Booth) */
  photoBoothTelechargeable?: boolean;
}

// Fiche événement d'un lieu (config de la borne, CDC page souvenir § 13). Montants en centimes.
export type GabaritEvenement = "bandelette" | "pola" | "planche" | "carte" | "paysage" | "bandelette-couchee";
export type LotJeu = "free" | "pct50" | "pct30" | "none";
/** Une composition de l'écran de choix de la borne : un gabarit du kit (le même peut revenir : 8 polas…) */
export interface CompositionEvenement {
  id: string;
  gabarit: GabaritEvenement;
}
/** Compositions sur l'écran de choix de la borne, au plus (maximumStaticDisplayCount) */
export const MAX_COMPOSITIONS = 9;

export interface ReglagesEvenement {
  /**
   * Thème de l'interface de la borne (uiKit) ; d'autres viendront quand la borne saura les afficher. En « cabine »,
   * l'API fixe les réglages de la cabine et la série chic (demande de l'équipe borne du 03/12/2026).
   */
  theme: "nightlife" | "cabine";
  lieu: {
    nom: string;
    ville: string | null;
    dateDebut: string;
    dateFin: string;
    /** « HH:mm » ; null : toute la journée */
    heureDebut: string | null;
    heureFin: string | null;
    ton: "club" | "bar" | "famille" | "pro";
    /** Photos d'exemple des cases des cadres : séries du logiciel, de la bibliothèque, photos du client (sur le lieu), de l'événement, caméra, aucune */
    illustrations: "festif" | "chic" | "serie" | "client" | "photos" | "camera" | "aucune";
    /** Série des cadres de l'accueil : « memes » = celle des cadres */
    illustrationsAccueil: "memes" | "festif" | "chic" | "serie" | "client" | "photos";
    /** Série de la bibliothèque choisie (« serie »), pour les cadres et pour l'accueil */
    illustrationsSerieId: number | null;
    illustrationsAccueilSerieId: number | null;
    avisGoogleUrl: string | null;
    instagram: string | null;
    tiktok: string | null;
    hashtag: string | null;
    assistance: { proprietaire: "selfizee" | "client"; telephone: string | null; email: string | null };
  };
  /** Compositions dans l'ordre de l'écran de choix ; accueil = ids des compositions mises en avant */
  gabarits: { choisis: CompositionEvenement[]; accueil: string[] };
  tarifs: {
    /** Reprendre les tarifs du lieu (la grille ci-dessous est alors celle du lieu) */
    herite: boolean;
    /** Événement gratuit : la borne ne fait rien payer (enablePayment à faux) ; la grille reste enregistrée */
    gratuit: boolean;
    paliers: { de: number; prixCents: number }[];
    palierMisEnAvant: number | null;
    libelleMisEnAvant: string;
    plusUnCents: number;
    numeriqueCents: number;
    codesPromo: boolean;
    jeu: { actif: boolean; lots: Record<LotJeu, number>; maxLotsParJour: number };
    reimpressionWeb: boolean;
    photoAppel: { actif: boolean; inactiviteSec: number };
    envoiPostal: { actif: boolean; fraisCents: number };
    /**
     * Envoi de la photo par e-mail proposé à la borne : adresse demandée avant ou après le paiement ; sujet et
     * message du mail propres à l'événement (null : le texte habituel)
     */
    envoiMail: { actif: boolean; moment: "avant" | "apres"; sujet: string | null; message: string | null };
  };
}

/** Cadre dessiné au studio pour une composition de l'événement (liste : sans le canvas). */
/** Photo d'exemple d'un événement (vignette en data URL), série des cadres ou de l'accueil. */
export interface IllustrationEvenement {
  id: number;
  cible: "cadres" | "accueil";
  forme: "carre" | "portrait" | "paysage";
  largeur: number;
  hauteur: number;
  vignette: string;
}

/** Série d'illustrations de la bibliothèque (Paramètres) : photos par forme et quatre aperçus. */
export interface SerieIllustrations {
  id: number;
  nom: string;
  actif: boolean;
  nbImages: number;
  formes: { carre: number; portrait: number; paysage: number };
  apercus: string[];
}

export interface CadreEvenement {
  id?: number;
  compositionId: string;
  gabarit: GabaritEvenement;
  nom: string;
  formatId: string;
  gabaritStudioId: string | null;
  nbPoses: number;
  vignette: string | null;
  /** Identifiant du dessin : le même pour un cadre et ses copies non retouchées */
  dessin?: string;
  updatedAt: string;
}

export interface FicheEvenementLieu {
  /** null tant que l'événement habituel n'est pas enregistré */
  id: number | null;
  /** Événement habituel du lieu, ou ponctuel (Halloween, une soirée…) */
  habituel: boolean;
  /** Nom d'un événement ponctuel */
  nom: string | null;
  enregistre: boolean;
  code: string | null;
  /** Mot de passe du tableau de bord de la borne (customerDashboardPassword du config.json) */
  motDePasseTableau: string | null;
  version: number;
  publieeLe: string | null;
  modifieDepuisPublication: boolean;
  reglages: ReglagesEvenement;
  /** Tarifs par défaut du lieu, repris par l'événement qui en hérite */
  tarifsLieu: { grille: GrilleTarifs; origine: OrigineGrille };
  horaires: { jourSemaine: number; ouverture: string; fermeture: string }[];
  controles: { niveau: "erreur" | "avertissement"; message: string }[];
}

/** Événement ponctuel d'un lieu, dans la liste */
export interface EvenementPonctuel {
  id: number;
  nom: string;
  code: string;
  dateDebut: string;
  dateFin: string;
  /** « HH:mm » ; null : toute la journée */
  heureDebut: string | null;
  heureFin: string | null;
  /** Reprend les tarifs du lieu */
  tarifsHerites: boolean;
  /** Événement gratuit : rien n'est payé à la borne */
  gratuit: boolean;
  /** Tarifs pratiqués (ceux du lieu s'il en hérite) */
  tarifs: GrilleTarifs;
  version: number;
  publieeLe: string | null;
  modifieDepuisPublication: boolean;
}

/**
 * Créneau d'événement booth programmé sur le lieu (avenant du 18/11/2026) : la Régie ne garde que le code, saisi sans
 * vérification, et ses dates ; la borne le charge par booth. GET/POST /lieux/:id/evenements-booth, PUT/DELETE …/:bid.
 */
export interface EvenementBooth {
  id: number;
  code: string;
  /** Libellé pour la Régie ; null : seulement le code */
  nom: string | null;
  origine: "booth";
  dateDebut: string;
  dateFin: string;
  heureDebut: string | null;
  heureFin: string | null;
  /**
   * Événement par défaut du lieu (30/11/2026) : il tourne hors programmation, à la place du par défaut de la Régie, et
   * ses dates ne comptent plus. Un seul par lieu. PUT …/evenements-booth/:bid/par-defaut { actif }.
   */
  parDefaut: boolean;
  creeLe: string;
  modifieLe: string;
  /** Zip « sur mesure » déposé pour ce code (avenant du 24/11/2026) ; null : jamais déposé, la borne prend booth */
  zip: ZipSurMesure | null;
  /** Autres lieux où ce code est programmé : le zip y est servi aussi */
  autresLieux: number;
  /**
   * Le code est programmé sur un lieu que l'utilisateur ne gère pas : le zip de ce code lui est fermé (dépôt, case,
   * téléchargement refusés par l'API, 403 ZIP_AUTRES_LIEUX). Revue du 03/12/2026.
   */
  zipVerrouille: boolean;
}

/**
 * Zip d'un événement booth sur mesure (avenant du 24/11/2026) : un par code booth, déposé dans la Régie et servi aux
 * bornes. POST …/evenements-booth/:bid/zip (le fichier), PUT …/:bid/sur-mesure { actif }, GET …/:bid/zip.
 */
export interface ZipSurMesure {
  /** Case « Événement sur mesure » : décochée, la borne reprend la version de booth */
  actif: boolean;
  /** Version du dernier dépôt (1, 2, 3…), servie quand la case est cochée */
  version: number;
  publieLe: string | null;
  taille: number | null;
  sha256: string | null;
  nomFichier: string | null;
  deposePar: string | null;
  /** complete : servi ; obsolete : fichier disparu, à redéposer */
  etat: "complete" | "obsolete" | "incomplete";
}

// ─── Suivi de la fiche lieu : commentaires et timeline ───

export interface Mentionnable {
  id: number;
  prenom: string;
  nom: string;
  role: string;
}

export interface CommentaireLieu {
  id: number;
  lieuId: number;
  texte: string;
  createdAt: string;
  modifieLe: string | null;
  auteur: { id: number; prenom: string; nom: string; photoUrl?: string | null } | null;
  mentions: { luLe: string | null; user: { id: number; prenom: string; nom: string } }[];
}

export interface ElementTimeline {
  cle: string;
  type: "COMMENTAIRE" | "LIEU" | "CONTRAT" | "BORNE" | "INTERVENTION" | "ALERTE" | "EVENEMENT" | "COMMISSION" | "CODES";
  date: string;
  titre: string;
  detail?: string | null;
  auteur?: string | null;
  /** Photo du compte Konitys de l'auteur (relevée à sa connexion) */
  auteurPhoto?: string | null;
  ton?: string;
  commentaire?: CommentaireLieu;
  /** Résolution d'une alerte : l'alerte à laquelle elle répond */
  reponseA?: { titre: string; date: string; detail: string };
}

export interface MesMentions {
  nonLues: number;
  mentions: {
    luLe: string | null;
    commentaire: { id: number; texte: string; createdAt: string; auteur: { prenom: string; nom: string } | null; lieu: { id: number; enseigne: string; ville: string | null } };
  }[];
}

// ─── Tarifs : base du parc → lieu → événement ───

export interface GrilleTarifs {
  paliers: { de: number; prixCents: number }[];
  palierMisEnAvant: number | null;
  libelleMisEnAvant: string;
  plusUnCents: number;
  /** Version numérique seule (imprimante indisponible) */
  numeriqueCents: number;
}

/** LIEU : tarifs propres au lieu ; BASE : tarifs de base du parc ; DEFAUT : grille d'usine (base pas encore saisie) */
export type OrigineGrille = "LIEU" | "BASE" | "DEFAUT";

export interface TarifsLieu {
  propre: GrilleTarifs | null;
  base: GrilleTarifs;
  effective: { grille: GrilleTarifs; origine: OrigineGrille };
}

/** Infos du lieu pour la borne, reprises par tous ses événements (Configuration → Infos du lieu). */
export type InfosLieuBorne = Pick<ReglagesEvenement["lieu"], "nom" | "ville" | "avisGoogleUrl" | "instagram" | "tiktok" | "hashtag" | "assistance">;
export interface ReponseInfosBorne {
  infos: InfosLieuBorne;
  /** Faux tant qu'elles n'ont pas été enregistrées sur le lieu (reprises de l'événement par défaut) */
  enregistrees: boolean;
  /** Horaires de la fiche du lieu (toute l'année) : la borne se met en veille en dehors */
  horaires: FicheEvenementLieu["horaires"];
}

// ─── Galerie des médias PikCloud ───

export const TYPES_MEDIA: Record<string, string> = {
  photo: "Photo",
  multipose: "Multipose",
  "photo-customized": "Photo personnalisée",
  boomerang: "Boomerang",
  video: "Vidéo",
  "gif-multipose": "GIF",
  slowmotion: "Slow motion",
};
export const libelleTypeMedia = (type: string) => TYPES_MEDIA[type] ?? type;

export interface MediaResume {
  uuid: string;
  filename: string;
  /** Nom du média avec extension, tel que PikCloud le donne (name_photo du JSON, sinon le lien) */
  nomFichier: string | null;
  codeEvent: string;
  type: string;
  video: boolean;
  extension: string | null;
  borne: string;
  datePhoto: string | null;
  datePrint: string | null;
  nbTirages: number | null;
  test: boolean;
  statut: "ABSENT" | "A_TELECHARGER" | "TELECHARGE" | "ERREUR" | "PURGE";
  /** Fichier supprimé : à la demande de l'invité (RGPD) ou après la durée de conservation ; null : raison non notée */
  purgeMotif?: "RGPD" | "CONSERVATION" | null;
  purgeLe?: string | null;
  jsonRecu: boolean;
  taille: number | null;
  recuLe: string;
  evenement: { id: number; code: string; nom: string | null; habituel: boolean } | null;
  /** Vignette JPEG en data URL ; null pour une vidéo, un média pas encore téléchargé ou purgé */
  vignette: string | null;
  /** Séance payée (ventes acceptées, hors cartes de test) : total encaissé ; dans la liste de la galerie seulement */
  venteSeance?: { montantTtcCents: number; paiements: number; moyenPaiement: string; tirages: number; approximatif?: boolean } | null;
  /**
   * Impression de la séance : tirages partis à l'imprimante (count_print du JSON, ou parcours ; null : la borne ne l'a pas
   * dit) et tirages payés qui n'en sont pas sortis (0 : rien ne manque). Un bourrage n'est pas encore signalé par la borne.
   */
  impression?: { tirages: number | null; manquants: number } | null;
  /** Lieu du média (liste de la galerie et page « Photos ») */
  lieu?: { id: number; enseigne: string; ville: string | null } | null;
}

export interface PageMedias {
  total: number;
  /** Séances payées, montant encaissé et séances payées aux tirages manquants, sur les filtres (hors filtres vente et impression) */
  ventes: { seancesPayees: number; montantTtcCents: number; tiragesManquants: number };
  /** Types de média présents sur les filtres (choix du filtre « Type ») */
  types: string[];
  page: number;
  parPage: number;
  medias: MediaResume[];
  /**
   * Page « Photos » (tous lieux) : événements booth de ces lieux sur la période, 30 au plus. Leurs photos restent chez
   * Booth et ne sont pas dans `medias` : la page le dit et renvoie vers la galerie de chaque créneau.
   */
  booth?: (CreneauBoothGalerie & { lieu: { id: number; enseigne: string; ville: string | null } })[];
  /** Nombre d'événements booth sur ces filtres (au-delà des 30 de `booth`) */
  boothTotal?: number;
  /** Séances payées et montant de tous ces événements booth réunis (une séance compte une fois) : s'ajoutent à `ventes` */
  ventesBooth?: { seancesPayees: number; montantTtcCents: number };
}

export interface ResumeMedias {
  total: number;
  derniere: string | null;
  /** Fichiers annoncés par PikCloud pas encore copiés (le worker repasse chaque minute) */
  enAttente: number;
  /** Fichiers abandonnés après les tentatives : relance manuelle (admin) ou renvoi PikCloud */
  enErreur: number;
  parEvenement: { id: number; code: string; nom: string | null; habituel: boolean; total: number }[];
  parType: { type: string; total: number }[];
  /** Créneaux booth du lieu : leurs photos restent chez Booth, la galerie les lit là-bas */
  booth?: CreneauBoothGalerie[];
}

/**
 * Galerie client d'un événement (galerie.selfizee.fr, API : docs/galerie-client.md) : lien et code d'accès à envoyer
 * au client, réglages, fréquentation et derniers envois par e-mail.
 */
export interface GalerieClientVue {
  lien: string;
  /** Code d'accès affiché (K7PX-2M9Q) */
  code: string;
  active: boolean;
  /** Ouverte aux visiteurs : active et date de fin pas passée */
  ouverte: boolean;
  /** Dernier jour (AAAA-MM-JJ, inclus) ; null : tant que les photos sont conservées */
  finLe: string | null;
  visites: number;
  telechargements: number;
  derniereVisite: string | null;
  creeLe: string;
  /** Objet et message proposé du mail de partage */
  sujet: string;
  messageParDefaut: string;
  envois: { id: number; destinataires: string[]; envoyeLe: string; erreur: string | null; par: string | null }[];
}

/** Créneau booth du lieu dans la galerie (jours « AAAA-MM-JJ », heures « HH:mm » de Paris) */
export interface CreneauBoothGalerie {
  id: number;
  code: string;
  nom: string | null;
  /** Événement booth par défaut du lieu : pas de dates, seulement celles choisies dans la galerie */
  parDefaut: boolean;
  dateDebut: string;
  dateFin: string;
  heureDebut: string | null;
  heureFin: string | null;
}

/** Photo d'un événement booth, lue chez Booth (adresses publiques de Booth, rien n'est copié dans la Régie) */
export interface PhotoBooth {
  uuid: string | null;
  borne: string | null;
  datePhoto: string | null;
  video: boolean;
  urlPhoto: string | null;
  urlVignette: string | null;
  nbTirages: number | null;
  test: boolean;
  /** Une vraie vente du lieu a le photo_uuid de cette photo */
  vendue: boolean;
  /** Page de la photo chez Booth ; null sans photo_uuid */
  lienBooth: string | null;
}

export interface PagePhotosBooth {
  total: number;
  page: number;
  parPage: number;
  /** Période demandée à Booth, heure locale « AAAA-MM-JJ HH:MM:SS » ; null : sans limite */
  du: string | null;
  au: string | null;
  /** Bornes affectées au lieu sur la période */
  bornes: string[];
  /**
   * Séances payées et montant encaissé de l'événement sur le lieu et la période : vraies ventes (acceptées, hors cartes
   * de test) dont le parcours de séance porte ce code. Toutes pages confondues.
   */
  ventes?: { seancesPayees: number; montantTtcCents: number };
  photos: PhotoBooth[];
}

export interface MediaDetail extends MediaResume {
  photoUuid: string | null;
  /** Page souvenir de la séance (QR imprimé) : base SOUVENIR_QR_BASE_URL + code d'événement + photo_uuid ; null sans JSON */
  pageSouvenir: string | null;
  /** Achat numérique sans tirage (digital_only du JSON) */
  numeriqueSeul: boolean;
  /** Imprimante du premier tirage (bornes récentes) : modèle, sinon file d'impression */
  imprimante: string | null;
  /** E-mails de la séance : inscriptions (page souvenir, ou adresses tapées sur la borne) et leurs envois */
  envois: { adresses: number; borne: number; envoyes: number; enAttente: number };
  dateSave: string | null;
  lieuId: number | null;
  sha256: string | null;
  telechargeLe: string | null;
  derniereErreur: string | null;
  /** JSON de la séance : ABSENT (PikCloud n'a envoyé que la photo), A_TELECHARGER, TELECHARGE ou ERREUR */
  dataStatut?: "ABSENT" | "A_TELECHARGER" | "TELECHARGE" | "ERREUR";
  /** Par photo_uuid, ou à défaut le paiement de la même borne juste après la prise de vue (approximatif) */
  vente: {
    id: string;
    horodatage: string;
    statut: string;
    montantTtcCents: number;
    moyenPaiement: string;
    nbTirages: number | null;
    produitLibelle: string | null;
    /** Paiements acceptés de la séance (0 : non payée) et passages au terminal, tentatives comprises */
    paiements?: number;
    tentatives?: number;
    /** Séance à 0 € : mode gratuit, code staff, sans tirage… */
    gratuite?: string | null;
    approximatif?: boolean;
  } | null;
  parcours: { id: string; issue: string; dureeS: number; tirages: number } | null;
}

/**
 * URL d'objet (blob) d'un fichier de l'API lu avec le jeton : pour une balise img ou video, qui n'enverrait
 * pas le jeton. À libérer avec URL.revokeObjectURL quand on n'en a plus besoin.
 */
export async function fichierProtege(chemin: string): Promise<string> {
  const t = await jeton();
  const res = await appeler(`${API_URL}${chemin}`, { headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...enTetesComme() } });
  if (!res.ok) throw new ErreurApi(res.status, await res.json().catch(() => ({})));
  return URL.createObjectURL(await res.blob());
}
