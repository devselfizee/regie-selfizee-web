"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type MouseEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, envoyerFichier, type EvenementBooth, type EvenementPonctuel, type FicheEvenementLieu, type GrilleTarifs } from "@/lib/api";
import { depuis, euros, jour, plusVieuxQue } from "@/lib/format";
import { usePerm } from "@/lib/perms";
import { affiche, creneauBooth, dansCombien, duAu, etatPublication, instantLisible, instants, maintenantParis, periode, reprise } from "@/lib/programmation";
import { Badge, Erreur } from "./Etat";
import { MenuActions } from "./MenuActions";
import { Modale } from "./Modale";
import { ChampsSurMesure, refusFichier, telechargerZip, type BorneDuLieu } from "./SurMesureBooth";

// Événements d'un lieu (maquettes « configuration-evenements » du 10/11/2026, retour du 12/11) : un seul bloc dans
// l'onglet Configuration, la ligne « Par défaut » puis les événements personnalisés, avec une recherche qui porte sur
// tous ; chaque ligne montre les tarifs pratiqués. Depuis le retour du 24/12/2026, les événements personnalisés sont
// rangés en trois sections (en cours, à venir, terminés) à la place des onglets « En cours et à venir / Passés / Tous » :
// les terminés sont repliés, et de deux événements en cours, la liste dit lequel s'affiche et lequel est masqué.
// La fenêtre « Nouvel événement » (nom, début et fin avec leur heure), la copie d'un événement, et la conversion
// d'un événement personnalisé en événement par défaut. Depuis l'avenant de l'équipe borne du 18/11/2026, la fenêtre
// propose aussi un « Événement booth » : un code booth saisi sans vérification, programmé sur un créneau, que la borne
// charge elle-même (pas de fiche, pas de publication). Depuis l'avenant du 24/11/2026, un créneau booth peut être
// « sur mesure » : dans sa fenêtre, la case et le dépôt du zip, servi aux bornes à la place de booth (SurMesureBooth.tsx).
// Depuis le 30/11/2026, un événement booth peut devenir le par défaut du lieu (menu ⋯ › « Utiliser comme événement par
// défaut ») : il tourne hors programmation à la place du par défaut de la Régie, et prend la première ligne du tableau.

/** « 12/11/2026 à 20:00 → 13/11/2026 à 06:00 » (en-tête de la fiche événement). */
export function dates(e: { dateDebut: string; dateFin: string; heureDebut?: string | null; heureFin?: string | null }) {
  const h = (d: string, heure?: string | null) => `${jour(d)}${heure ? ` à ${heure}` : ""}`;
  if (e.dateDebut === e.dateFin && !e.heureDebut && !e.heureFin) return jour(e.dateDebut);
  return `${h(e.dateDebut, e.heureDebut)} → ${h(e.dateFin, e.heureFin)}`;
}

const pageEvenement = (lieuId: number, eid?: number | null) => (eid ? `/lieux/${lieuId}/evenement/${eid}` : `/lieux/${lieuId}/evenement`);

/** L'événement à copier : `eid` null = celui par défaut. */
export interface SourceCopie {
  eid: number | null;
  nom: string;
  dateDebut?: string;
  dateFin?: string;
  heureDebut?: string | null;
  heureFin?: string | null;
}

/** Lendemain d'un jour « AAAA-MM-JJ ». */
const lendemain = (ymd: string) => new Date(Date.parse(`${ymd}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Fenêtre « Nouvel événement » : nom, début et fin avec leur heure ; ouvre la page de l'événement une fois créé.
 * Avec `source`, c'est une copie de cet événement (cadres, tarifs, options). Sans date de fin : une seule
 * soirée, qui finit le lendemain si l'heure de fin est avant celle du début.
 */
export function FormNouvelEvenement({ lieuId, onAnnuler, source }: { lieuId: number; onAnnuler: () => void; source?: SourceCopie }) {
  const client = useQueryClient();
  const router = useRouter();
  const [nom, setNom] = useState(source ? `${source.nom} (copie)`.slice(0, 80) : "");
  const [debut, setDebut] = useState(source?.dateDebut ?? "");
  const [heureDebut, setHeureDebut] = useState(source ? source.heureDebut ?? "" : "20:00");
  const [fin, setFin] = useState(source?.dateFin && source.dateFin !== source.dateDebut ? source.dateFin : "");
  const [heureFin, setHeureFin] = useState(source ? source.heureFin ?? "" : "06:00");

  // Sans date de fin : le même jour, ou le lendemain matin pour une soirée (20:00 → 06:00)
  const dateFin = fin || (debut && heureDebut && heureFin && heureFin <= heureDebut ? lendemain(debut) : debut);
  const saisie = { nom: nom.trim(), dateDebut: debut, dateFin, heureDebut: heureDebut || null, heureFin: heureFin || null };
  const finAvantDebut = Boolean(debut) && instants(saisie).fin <= instants(saisie).debut;

  const url = source
    ? `${source.eid ? `/lieux/${lieuId}/evenements-ponctuels/${source.eid}` : `/lieux/${lieuId}/evenement`}/dupliquer`
    : `/lieux/${lieuId}/evenements-ponctuels`;
  const creer = useMutation({
    mutationFn: () => api<{ id: number | null }>(url, { method: "POST", json: saisie }),
    onSuccess: (f) => {
      client.invalidateQueries({ queryKey: ["evenements-ponctuels", lieuId] });
      router.push(pageEvenement(lieuId, f.id));
    },
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        creer.mutate();
      }}
    >
      <label className="block">
        <span className="etiquette">Nom *</span>
        <input className="champ" required maxLength={80} placeholder="Halloween, Noël…" value={nom} onChange={(e) => setNom(e.target.value)} />
      </label>
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <label className="block">
          <span className="etiquette">Début *</span>
          <input className="champ" type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">à</span>
          <input className="champ" type="time" value={heureDebut} onChange={(e) => setHeureDebut(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Fin</span>
          <input className="champ" type="date" min={debut || undefined} value={fin} onChange={(e) => setFin(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">à</span>
          <input className="champ" type="time" value={heureFin} onChange={(e) => setHeureFin(e.target.value)} />
        </label>
      </div>
      <p className="text-xs text-ink-muted">
        Sans date de fin : une seule soirée, jusqu&apos;au lendemain si l&apos;heure de fin est avant celle du début. Sans heure : toute la journée.
        {source && <> Copie de « {source.nom} » : mêmes cadres, tarifs et options, avec son propre code. L&apos;original ne change pas.</>}
      </p>
      {finAvantDebut && <p role="alert" className="text-sm text-crit-ink">La fin est avant le début.</p>}
      {creer.error && <Erreur erreur={creer.error} />}
      <div className="-mx-4 -mb-4 flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" className="bouton-second" onClick={onAnnuler}>Annuler</button>
        <button type="submit" className="bouton" disabled={creer.isPending || !nom.trim() || !debut || finAvantDebut}>
          {creer.isPending ? (source ? "Copie…" : "Création…") : source ? "Dupliquer" : "Créer l'événement"}
        </button>
      </div>
    </form>
  );
}

/** Code booth : 3 à 8 lettres ou chiffres (la saisie est mise en majuscules, jamais vérifiée auprès de booth). */
const CODE_BOOTH = /^[A-Z0-9]{3,8}$/;
const AIDE_CRENEAU_BOOTH =
  "Le code est celui de l'événement dans booth, repris tel quel : la Régie ne le vérifie pas. À l'heure du créneau, la borne le charge " +
  "elle-même, puis revient à la programmation du lieu. Sans date de fin : une seule soirée, jusqu'au lendemain si l'heure de fin est avant celle du début.";

/**
 * Fenêtre « Événement booth » : le code booth, un nom facultatif, début et fin avec leur heure, et la case « Événement
 * sur mesure » avec son zip (avenant du 24/11/2026). Crée le créneau, ou le modifie avec `booth`. La Régie ne vérifie pas
 * le code auprès de booth : si la borne ne le trouve pas, elle le signale en échec. Le zip, lui, est contrôlé à l'envoi.
 */
export function FormEvenementBooth({ lieuId, onAnnuler, booth, bornes }: { lieuId: number; onAnnuler: () => void; booth?: EvenementBooth; bornes: BorneDuLieu[] }) {
  const client = useQueryClient();
  // Une fois créé, le formulaire modifie ce créneau : si le zip est refusé, on en choisit un autre sans recréer le créneau
  const [creneau, setCreneau] = useState<EvenementBooth | undefined>(booth);
  const [code, setCode] = useState(booth?.code ?? "");
  const [nom, setNom] = useState(booth?.nom ?? "");
  const [debut, setDebut] = useState(booth?.dateDebut ?? "");
  const [heureDebut, setHeureDebut] = useState(booth ? booth.heureDebut ?? "" : "20:00");
  const [fin, setFin] = useState(booth && booth.dateFin !== booth.dateDebut ? booth.dateFin : "");
  const [heureFin, setHeureFin] = useState(booth ? booth.heureFin ?? "" : "06:00");
  const [surMesure, setSurMesure] = useState(booth?.zip?.actif ?? false);
  const [fichier, setFichier] = useState<File | null>(null);
  const [progression, setProgression] = useState<number | null>(null);

  const dateFin = fin || (debut && heureDebut && heureFin && heureFin <= heureDebut ? lendemain(debut) : debut);
  const saisie = { code: code.trim().toUpperCase(), nom: nom.trim() || null, dateDebut: debut, dateFin, heureDebut: heureDebut || null, heureFin: heureFin || null };
  const codeValide = CODE_BOOTH.test(saisie.code);
  const finAvantDebut = Boolean(debut) && instants(saisie).fin <= instants(saisie).debut;
  // Le zip est celui du code : celui affiché ne vaut plus si le code a été changé dans le formulaire
  const codeChange = creneau !== undefined && saisie.code !== creneau.code;
  const zip = creneau && !codeChange ? creneau.zip : null;
  // Code programmé sur un lieu que l'utilisateur ne gère pas : le zip lui est fermé (connu une fois le créneau enregistré)
  const zipVerrouille = Boolean(creneau && !codeChange && creneau.zipVerrouille);
  const refus = surMesure ? refusFichier(fichier) : null;
  const zipManquant = surMesure && !fichier && !zip;

  const enregistrer = useMutation({
    mutationFn: async () => {
      let c = creneau
        ? await api<EvenementBooth>(`/lieux/${lieuId}/evenements-booth/${creneau.id}`, { method: "PUT", json: saisie })
        : await api<EvenementBooth>(`/lieux/${lieuId}/evenements-booth`, { method: "POST", json: saisie });
      setCreneau(c);
      if (surMesure && fichier) {
        c = await envoyerFichier<EvenementBooth>(`/lieux/${lieuId}/evenements-booth/${c.id}/zip`, fichier, {
          type: "application/zip",
          entetes: { "X-Nom-Fichier": encodeURIComponent(fichier.name) },
          onProgression: setProgression,
        });
      } else if (c.zip && c.zip.actif !== surMesure && !c.zipVerrouille) {
        // Zip fermé (code programmé sur un lieu hors de son périmètre) : la case n'est pas à lui, on n'y touche pas
        c = await api<EvenementBooth>(`/lieux/${lieuId}/evenements-booth/${c.id}/sur-mesure`, { method: "PUT", json: { actif: surMesure } });
      }
      return c;
    },
    onSuccess: onAnnuler,
    onSettled: () => {
      setProgression(null);
      client.invalidateQueries({ queryKey: ["evenements-booth", lieuId] });
      client.invalidateQueries({ queryKey: ["evenements-installations", lieuId] });
    },
  });
  // Créneau créé, mais zip refusé (code du config.json, taille…) : le formulaire reste ouvert sur le créneau créé
  const zipRefuseApresCreation = !booth && creneau !== undefined && enregistrer.isError;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        enregistrer.mutate();
      }}
    >
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        {/* Explications en info-bulle (retour du 25/11 : trop de texte dans la fenêtre) */}
        <label className="block" title={AIDE_CRENEAU_BOOTH}>
          <span className="etiquette">Code booth *</span>
          <input
            className="champ font-mono uppercase"
            required
            maxLength={8}
            placeholder="AB12"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            aria-invalid={code.length > 0 && !codeValide}
          />
        </label>
        <label className="block">
          <span className="etiquette">Nom</span>
          <input className="champ" maxLength={80} placeholder="Soirée privée, mariage…" value={nom} onChange={(e) => setNom(e.target.value)} />
        </label>
      </div>
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <label className="block">
          <span className="etiquette">Début *</span>
          <input className="champ" type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">à</span>
          <input className="champ" type="time" value={heureDebut} onChange={(e) => setHeureDebut(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Fin</span>
          <input className="champ" type="date" min={debut || undefined} value={fin} onChange={(e) => setFin(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">à</span>
          <input className="champ" type="time" value={heureFin} onChange={(e) => setHeureFin(e.target.value)} />
        </label>
      </div>
      {creneau?.parDefaut && (
        <p className="text-xs text-ink-2">Événement par défaut du lieu : il tourne hors programmation, ces dates ne comptent pas tant qu&apos;il le reste.</p>
      )}
      {code.length > 0 && !codeValide && <p role="alert" className="text-sm text-crit-ink">Le code fait 3 à 8 lettres ou chiffres.</p>}
      {finAvantDebut && <p role="alert" className="text-sm text-crit-ink">La fin est avant le début.</p>}
      <ChampsSurMesure
        lieuId={lieuId}
        creneauId={creneau?.id ?? null}
        code={saisie.code}
        zip={zip}
        autresLieux={creneau && !codeChange ? creneau.autresLieux : 0}
        verrouille={zipVerrouille}
        bornes={bornes}
        codeChange={codeChange}
        surMesure={surMesure}
        onSurMesure={setSurMesure}
        fichier={fichier}
        onFichier={setFichier}
      />
      {progression !== null && <progress className="h-2 w-full" value={progression} max={1} aria-label="Envoi du zip" />}
      {zipRefuseApresCreation && <p className="text-sm font-medium">Le créneau est programmé, mais le zip n&apos;a pas été pris :</p>}
      {enregistrer.error && <Erreur erreur={enregistrer.error} />}
      <div className="-mx-4 -mb-4 flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" className="bouton-second" onClick={onAnnuler}>{zipRefuseApresCreation ? "Fermer" : "Annuler"}</button>
        <button type="submit" className="bouton" disabled={enregistrer.isPending || !codeValide || !debut || finAvantDebut || Boolean(refus) || zipManquant}>
          {enregistrer.isPending
            ? progression !== null
              ? `Envoi du zip… ${Math.round(progression * 100)} %`
              : "Enregistrement…"
            : creneau
              ? "Enregistrer"
              : "Programmer"}
        </button>
      </div>
    </form>
  );
}

type Genre = "regie" | "booth";
/** Fenêtre « Nouvel événement » : un événement de la Régie (fiche, cadres, publication) ou un code booth à programmer. */
function FormNouveau({ lieuId, onAnnuler, bornes }: { lieuId: number; onAnnuler: () => void; bornes: BorneDuLieu[] }) {
  const [genre, setGenre] = useState<Genre>("regie");
  return (
    <div className="space-y-4">
      <Segments<Genre>
        libelle="Type d'événement"
        valeur={genre}
        onChange={setGenre}
        choix={[
          { cle: "regie", libelle: "Événement de la Régie", aide: "Cadres, tarifs et options réglés ici, publié vers la borne" },
          { cle: "booth", libelle: "Événement booth", aide: "Un code booth programmé sur un créneau, chargé par la borne" },
        ]}
      />
      {genre === "regie" ? <FormNouvelEvenement lieuId={lieuId} onAnnuler={onAnnuler} /> : <FormEvenementBooth lieuId={lieuId} onAnnuler={onAnnuler} bornes={bornes} />}
    </div>
  );
}

/** Boutons collés (filtre, échelle de la frise) : celui choisi en noir. */
export function Segments<T extends string>({ choix, valeur, onChange, libelle }: {
  choix: { cle: T; libelle: ReactNode; desactive?: boolean; aide?: string }[];
  valeur: T;
  onChange: (v: T) => void;
  libelle: string;
}) {
  return (
    // w-fit : à la largeur des choix, même seul sur sa ligne (fenêtre « Nouvel événement »)
    <div role="group" aria-label={libelle} className="flex w-fit overflow-hidden rounded-lg border border-line-strong bg-surface">
      {choix.map((c) => (
        <button
          key={c.cle}
          type="button"
          aria-pressed={valeur === c.cle}
          disabled={c.desactive}
          title={c.aide}
          onClick={() => onChange(c.cle)}
          className={`h-9 px-3.5 text-sm font-medium whitespace-nowrap disabled:cursor-not-allowed ${valeur === c.cle ? "bg-ink text-white" : "text-ink hover:bg-surface-2 disabled:text-ink-muted disabled:hover:bg-transparent"}`}
        >
          {c.libelle}
        </button>
      ))}
    </div>
  );
}

/** État de publication d'un événement, dans la liste. */
export function Publication({ e, maintenant }: { e: EvenementPonctuel; maintenant: string }) {
  const etat = etatPublication(e, maintenant);
  if (etat === "brouillon") return <Badge ton="neutre">Brouillon</Badge>;
  if (etat === "jamais") return <Badge ton="warn">Jamais publié</Badge>;
  return <EtatPublie version={e.version} publieeLe={e.publieeLe} modifie={e.modifieDepuisPublication} />;
}

/** GET /lieux/:id/evenements/installations : dernière étape et dernière version installée, par code et par borne */
export interface InstallationsLieu {
  bornes: BorneDuLieu[];
  parCode: Record<string, Record<string, { dernier: { etat: string; version: number; le: string; message: string | null } | null; installe: { version: number; le: string } | null }>>;
}

const ETAPES_INSTALLATION: Record<string, string> = { DEMANDE: "demandée", ENVOYE: "en téléchargement", TELECHARGE: "téléchargée, pas encore installée", ECHEC: "échec" };

/**
 * La version publiée est-elle arrivée sur chaque borne du lieu ? (retour de Sébastien du 16/11) D'après le journal
 * des téléchargements : à jour, en cours, en échec, ancienne version, ou jamais téléchargé.
 */
function SurLesBornes({ code, version, installations, booth = false, surMesureDepuis = null }: {
  code: string | null;
  version: number;
  installations?: InstallationsLieu;
  booth?: boolean;
  /** Événement booth sur mesure : date du zip déposé (une borne qui signale la version 0 après n'est pas à jour) */
  surMesureDepuis?: string | null;
}) {
  // Un créneau booth n'a pas de version (toujours 0) : on montre seulement ce que la borne a signalé
  if (!code || (version === 0 && !booth) || !installations?.bornes.length) return null;
  const parBorne = installations.parCode[code] ?? {};
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {installations.bornes.map((b) => {
        const { dernier, installe } = parBorne[b.id] ?? { dernier: null, installe: null };
        const aJour = installe && installe.version >= version;
        // Étape plus récente que la dernière installation (téléchargement de la nouvelle version en cours, ou raté)
        const enCours = dernier && dernier.etat !== "INSTALLE" && (!installe || dernier.le > installe.le) ? dernier : null;
        // Sur mesure : une borne d'avant l'avenant du 24/11/2026 prend l'événement chez booth et le signale en version 0
        const priseChezBooth = Boolean(
          surMesureDepuis && !aJour && dernier && dernier.version === 0 && dernier.etat !== "ECHEC" && dernier.etat !== "DEMANDE" && dernier.le > surMesureDepuis
        );
        // Un échec plus récent que l'installation passe devant « à jour » : pour un booth, c'est le code refusé par booth
        // (BadEventCode) après avoir tourné ; pour un événement Régie, une version qui ne se recharge plus.
        const [ton, texte, titre] = enCours?.etat === "ECHEC"
          ? (["text-bad", booth ? `échec : ${enCours.message ?? "sans message"}` : `échec v${enCours.version}`, enCours.message ?? `Échec ${depuis(enCours.le)}`] as const)
          : aJour
            ? (["text-good", booth ? "installé sur la borne" : `à jour (v${installe.version})`, `Installé ${depuis(installe.le)}`] as const)
            : priseChezBooth
              ? ([
                  "text-bad",
                  `a pris la version booth : logiciel à mettre à jour${b.logicielVersion ? ` (v${b.logicielVersion})` : ""}`,
                  `Après le dépôt du zip, la borne a chargé l'événement chez booth (version 0) : son logiciel est d'avant l'avenant du 24/11/2026`,
                ] as const)
            : enCours && !booth && enCours.version < version
              ? // La dernière trace de la borne porte sur une version dépassée : elle n'est pas revenue chercher la nouvelle
                ([
                  "text-warn-ink",
                  `v${version} pas encore demandée par la borne (dernière trace : v${enCours.version} ${ETAPES_INSTALLATION[enCours.etat] ?? enCours.etat.toLowerCase()} ${depuis(enCours.le)})`,
                  `La borne n'a pas redemandé cet événement depuis la publication de la version ${version}`,
                ] as const)
            : enCours
              ? (["text-warn-ink", `v${enCours.version} ${ETAPES_INSTALLATION[enCours.etat] ?? enCours.etat.toLowerCase()} ${depuis(enCours.le)}`, depuis(enCours.le)] as const)
              : installe
                ? (["text-warn-ink", `v${installe.version} installée, v${version} pas encore`, `v${installe.version} installée ${depuis(installe.le)}`] as const)
                : (["text-ink-muted", booth ? "pas encore chargé" : "pas encore téléchargé", booth ? "La borne n'a pas encore signalé ce code" : "Aucun téléchargement de cet événement par cette borne"] as const);
        // Borne pas à jour et sans signe de vie depuis plus d'une heure : elle ne viendra pas chercher la version
        const muette = !aJour && b.dernierHeartbeat !== undefined && plusVieuxQue(b.dernierHeartbeat, 60);
        const signe = b.dernierHeartbeat === undefined ? "" : ` · dernier signe de vie de la borne : ${depuis(b.dernierHeartbeat)}`;
        return (
          <li key={b.id} className={ton} title={`${titre}${signe}`}>
            <span className="font-medium">{b.identifiant}</span> · {texte}
            {muette && <span className="text-bad"> · borne sans signe de vie {b.dernierHeartbeat ? `depuis ${depuis(b.dernierHeartbeat).replace("il y a ", "")}` : "jusqu'ici"}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** État d'un créneau booth : chargé chez booth, ou sur mesure (zip déposé dans la Régie, avenant du 24/11/2026). */
function EtatBooth({ zip }: { zip: EvenementBooth["zip"] }) {
  if (zip?.actif && zip.etat !== "complete") {
    return <span title="Le fichier du zip n'est plus sur le serveur : à redéposer"><Badge ton="crit">Zip à redéposer</Badge></span>;
  }
  if (zip?.actif) {
    return <span title={`Zip version ${zip.version} déposé dans la Régie, servi aux bornes à la place de booth`}><Badge ton="ok">Sur mesure · v{zip.version}</Badge></span>;
  }
  const titre = zip ? `Zip version ${zip.version} retiré : la borne charge ce code chez booth` : "Événement booth : rien à publier, la borne le charge elle-même avec ce code";
  return <span title={titre}><Badge ton="neutre">Booth</Badge></span>;
}

/** « Publié » ou « À publier » (modifié depuis) ; version et date au survol. */
function EtatPublie({ version, publieeLe, modifie }: { version: number; publieeLe: string | null; modifie: boolean }) {
  const le = publieeLe ? new Date(publieeLe).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }) : "";
  const detail = `Version ${version} publiée le ${le}${modifie ? " · modifié depuis, à republier" : ""}`;
  return (
    <span title={detail} className="w-fit">
      {modifie ? <Badge ton="warn">À publier</Badge> : <Badge ton="ok">Publié</Badge>}
    </span>
  );
}

/**
 * « Utiliser comme événement par défaut » pour un événement booth : il tourne hors programmation, à la place du par
 * défaut de la Régie. Rien n'est copié ni supprimé : retirer le par défaut rend la main à l'événement de la Régie.
 */
function BoothParDefaut({ lieuId, booth, onFermer }: { lieuId: number; booth: EvenementBooth; onFermer: () => void }) {
  const client = useQueryClient();
  const definir = useMutation({
    mutationFn: () => api(`/lieux/${lieuId}/evenements-booth/${booth.id}/par-defaut`, { method: "PUT", json: { actif: true } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["evenements-booth", lieuId] });
      onFermer();
    },
  });
  return (
    <div className="space-y-4 text-sm">
      <p>
        Les bornes du lieu feront tourner <b>{booth.nom ?? `Booth ${booth.code}`}</b> ({booth.code}) <b>tout le temps, hors programmation</b>, à la place de
        l&apos;événement par défaut de la Régie. Ses dates ne comptent plus. Un événement programmé garde la priorité pendant son créneau.
      </p>
      <p className="text-ink-2">
        C&apos;est un événement booth : pendant qu&apos;il tourne, la galerie, la page souvenir et les réglages de l&apos;événement par défaut de la Régie ne servent
        pas. L&apos;événement de la Régie n&apos;est pas supprimé : il reprend dès que vous retirez celui-ci du par défaut.
      </p>
      {definir.error && <Erreur erreur={definir.error} />}
      <div className="-mx-4 -mb-4 flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" className="bouton-second" onClick={onFermer}>Annuler</button>
        <button type="button" className="bouton" disabled={definir.isPending} onClick={() => definir.mutate()}>
          {definir.isPending ? "Enregistrement…" : "Utiliser comme événement par défaut"}
        </button>
      </div>
    </div>
  );
}

const sansAccents = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const COLONNES = 5;
const LIGNE = "cursor-pointer border-b border-line/60 hover:bg-surface-2";
const CODE = "ml-2 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7rem] font-bold whitespace-nowrap text-ink-2";

/**
 * Les trois sections du bloc (retours du 24/12/2026) : chacune est un cadre, avec un bandeau de titre (pictogramme et
 * compteur à sa couleur : vert pour ce qui tourne, violet pour ce qui arrive, gris pour ce qui est fini) et ses lignes
 * dedans, séparées par un filet. Pas de liseré de couleur sur le côté des lignes (retour : « trop IA »).
 */
type CleSection = "en-cours" | "a-venir" | "termines";
const SECTIONS: Record<CleSection, { titre: string; teinte: string; vide: string | null }> = {
  "en-cours": { titre: "En cours", teinte: "bg-ok-bg text-ok-ink", vide: "Aucun événement programmé en ce moment : c'est le par défaut qui tourne." },
  "a-venir": { titre: "À venir", teinte: "bg-accent/10 text-accent", vide: "Aucun événement à venir." },
  termines: { titre: "Terminés", teinte: "bg-surface-2 text-ink-2", vide: null },
};
// Une ligne dans le cadre de sa section : les cellules portent le filet du bas et les bords du cadre (un tableau à
// bordures séparées n'affiche pas celles des lignes) ; la dernière ligne ferme le cadre avec ses coins arrondis
const LIGNE_SECTION = "cursor-pointer [&>td]:border-b [&>td]:border-line [&>td:first-child]:border-l [&>td:last-child]:border-r last:[&>td:first-child]:rounded-bl-lg last:[&>td:last-child]:rounded-br-lg";

// La ligne « Par défaut » : même principe que les sections, un filet tout autour (au vert du par défaut sur la frise),
// à la place du liseré de gauche des maquettes d'origine. Elle doit se repérer d'un coup d'œil (retours du
// 24/12/2026) : un vert franc, pas le vert très pâle d'origine qui se confondait avec les bandeaux gris des sections,
// ni un fond blanc qui en faisait une ligne comme une autre.
const LIGNE_DEFAUT = "cursor-pointer bg-[#0E9F8A]/[0.13] hover:bg-[#0E9F8A]/[0.2] [&>td]:border-y [&>td]:border-[#0E9F8A]/50 [&>td:first-child]:border-l [&>td:last-child]:border-r";

/** Pictogramme du par défaut : une boucle (il tourne tout le temps, hors programmation), en vert plein comme sa barre sur la frise ; gris quand il est en réserve. */
function PictoDefaut({ enReserve = false }: { enReserve?: boolean }) {
  return (
    <span aria-hidden className={`mr-2.5 inline-grid h-6 w-6 place-items-center rounded-md align-middle ${enReserve ? "bg-surface-2 text-ink-2" : "bg-[#0E9F8A] text-white"}`}>
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 7.5V7a3 3 0 0 1 3-3h6.5M10.5 2l2 2-2 2M13 8.5V9a3 3 0 0 1-3 3H3.5M5.5 14l-2-2 2-2" />
      </svg>
    </span>
  );
}

/** Pictogramme d'une section : lecture (en cours), calendrier (à venir), coche (terminés). */
function PictoSection({ cle }: { cle: CleSection }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {cle === "en-cours" && <path d="M5.5 3.5v9l7-4.5z" fill="currentColor" />}
      {cle === "a-venir" && <path d="M2.5 4.5h11v9h-11zM2.5 7.5h11M5.5 2.5v3M10.5 2.5v3" />}
      {cle === "termines" && <path d="M3 8.5l3.2 3.2L13 4.5" />}
    </svg>
  );
}

/** « En ce moment » : la pastille de ce qui s'affiche (un événement programmé, ou le par défaut), avec son point qui bat. */
function EnCeMoment({ surVert = false }: { /** Sur la ligne verte du par défaut : fond blanc, pour rester lisible */ surVert?: boolean }) {
  return (
    <span className={`ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 align-middle text-xs font-semibold text-ok-ink ${surVert ? "bg-surface" : "bg-ok-bg"}`}>
      <span aria-hidden className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-good" />
      </span>
      En ce moment
    </span>
  );
}

/**
 * Tarifs pratiqués, en court : les prix des paliers (« 3,50 · 3,00 · 2,50 € », celui mis en avant en couleur) ; le
 * détail (paliers, +1 pour un pote, origine) au survol.
 */
export function TarifsCourts({ grille: g, herite, gratuit }: { grille: GrilleTarifs; herite: boolean; gratuit?: boolean }) {
  if (gratuit)
    return (
      <span className="text-sm font-semibold whitespace-nowrap" title="Événement gratuit : la borne ne fait rien payer">
        Gratuit
      </span>
    );
  const detail = [
    ...g.paliers.map((p) => `${p.de === 1 ? "1 tirage" : `dès ${p.de}`} : ${euros(p.prixCents)}${g.palierMisEnAvant === p.de ? " (mis en avant)" : ""}`),
    ...(g.plusUnCents ? [`+1 pour un pote : ${euros(g.plusUnCents)}`] : []),
    `version numérique : ${euros(g.numeriqueCents)}`,
    herite ? "tarifs du lieu" : "tarifs propres à l'événement",
  ].join(" · ");
  const prix = (c: number) => (c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <span className="tabular text-sm whitespace-nowrap" title={detail}>
      {g.paliers.map((p, i) => (
        <span key={p.de}>
          {i > 0 && <span className="text-ink-muted"> · </span>}
          <span className={g.palierMisEnAvant === p.de ? "font-semibold text-accent" : ""}>{prix(p.prixCents)}</span>
        </span>
      ))}{" "}
      €
    </span>
  );
}

/** État de publication de l'événement par défaut. */
function PublicationDefaut({ d }: { d: FicheEvenementLieu }) {
  if (!d.enregistre) return <Badge ton="warn">Pas enregistré</Badge>;
  if (d.version === 0) return <Badge ton="warn">Jamais publié</Badge>;
  return <EtatPublie version={d.version} publieeLe={d.publieeLe} modifie={d.modifieDepuisPublication} />;
}

/**
 * « Utiliser comme événement par défaut » : le par défaut reprend le contenu de l'événement (réglages, cadres,
 * photos d'exemple) et garde son code ; l'événement d'origine peut être supprimé dans la foulée.
 */
function DevenirDefaut({ lieuId, e, onFermer }: { lieuId: number; e: EvenementPonctuel; onFermer: () => void }) {
  const client = useQueryClient();
  const router = useRouter();
  const [supprimer, setSupprimer] = useState(false);
  const convertir = useMutation({
    mutationFn: () => api(`/lieux/${lieuId}/evenements-ponctuels/${e.id}/devenir-defaut`, { method: "POST", json: { supprimer } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["evenements-ponctuels", lieuId] });
      client.invalidateQueries({ queryKey: ["evenement-lieu", lieuId] });
      router.push(pageEvenement(lieuId));
    },
  });
  return (
    <div className="space-y-4 text-sm">
      <p>
        L&apos;événement par défaut reprend les cadres, tarifs et options de « {e.nom} ». Il <b>garde son code</b> : les bornes réglées
        sur le par défaut n&apos;ont rien à retaper. Le contenu actuel du par défaut est remplacé. Pensez ensuite à le publier.
      </p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={supprimer} onChange={(ev) => setSupprimer(ev.target.checked)} />
        <span>
          Supprimer « {e.nom} » ensuite <span className="text-ink-muted">(son code {e.code} ne fonctionnera plus)</span>
        </span>
      </label>
      {convertir.error && <Erreur erreur={convertir.error} />}
      <div className="-mx-4 -mb-4 flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" className="bouton-second" onClick={onFermer}>Annuler</button>
        <button type="button" className="bouton" disabled={convertir.isPending} onClick={() => convertir.mutate()}>
          {convertir.isPending ? "Conversion…" : "Utiliser comme événement par défaut"}
        </button>
      </div>
    </div>
  );
}

/** Une ligne de la liste : un événement Régie ou un créneau booth (identifiant négatif, voir creneauBooth). */
type Ligne = (EvenementPonctuel & { origine: "regie" }) | (ReturnType<typeof creneauBooth> & { booth: EvenementBooth });

/** Bloc « Événements » de l'onglet Configuration : la ligne « Par défaut », puis les événements personnalisés et les créneaux booth. */
export function EvenementsLieu({ lieuId, defaut, liste, booth, boothDefaut = null }: {
  lieuId: number;
  defaut: FicheEvenementLieu;
  liste: EvenementPonctuel[];
  /** Créneaux booth datés (sans le par défaut) */
  booth: EvenementBooth[];
  /** Événement booth par défaut du lieu : il remplace l'événement par défaut de la Régie hors programmation */
  boothDefaut?: EvenementBooth | null;
}) {
  const client = useQueryClient();
  const peutModifier = usePerm("evenements.edit");
  // Arrivée de chaque version sur les bornes du lieu, rafraîchie toutes les 30 s (on publie, puis on regarde la borne la charger)
  const installations = useQuery({
    queryKey: ["evenements-installations", lieuId],
    queryFn: () => api<InstallationsLieu>(`/lieux/${lieuId}/evenements/installations`),
    refetchInterval: 30_000,
  });
  const [terminesOuverts, setTerminesOuverts] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [creation, setCreation] = useState(false);
  const [copie, setCopie] = useState<SourceCopie | null>(null);
  const [versDefaut, setVersDefaut] = useState<EvenementPonctuel | null>(null);
  const [boothModifie, setBoothModifie] = useState<EvenementBooth | null>(null);
  const [boothVersDefaut, setBoothVersDefaut] = useState<EvenementBooth | null>(null);
  // « Publier » / « Republier » depuis la liste (eid null : l'événement par défaut). Republier sans modification crée
  // une nouvelle version, que les bornes retéléchargent : plus besoin d'une fausse modification pour forcer la mise à jour.
  const publier = useMutation({
    mutationFn: (eid: number | null) => api(`/lieux/${lieuId}/${eid === null ? "evenement" : `evenements-ponctuels/${eid}`}/publier`, { method: "POST" }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["evenement-lieu", lieuId] });
      client.invalidateQueries({ queryKey: ["evenements-ponctuels", lieuId] });
      client.invalidateQueries({ queryKey: ["evenements-installations", lieuId] });
    },
  });
  const actionPublier = (e: { eid: number | null; nom: string; version: number; modifie: boolean }) => ({
    libelle: e.modifie ? "Publier" : "Republier",
    aide: e.modifie ? "Envoie cette version aux bornes" : "Nouvelle version sans modification : les bornes la retéléchargent",
    onClick: () => {
      const question = e.modifie
        ? `Publier « ${e.nom} » ? Les bornes du lieu chargeront la version ${e.version + 1}.`
        : `Republier « ${e.nom} » sans modification ? La version ${e.version + 1} sera créée et les bornes du lieu la retéléchargeront.`;
      if (confirm(question)) publier.mutate(e.eid);
    },
  });
  // Retirer le booth du par défaut : il redevient un créneau daté, l'événement par défaut de la Régie reprend
  const retirerDefaut = useMutation({
    mutationFn: (bid: number) => api(`/lieux/${lieuId}/evenements-booth/${bid}/par-defaut`, { method: "PUT", json: { actif: false } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["evenements-booth", lieuId] }),
  });
  const bornesLieu = installations.data?.bornes ?? [];
  const recupererZip = useMutation({ mutationFn: (bid: number) => telechargerZip(lieuId, bid) });
  const supprimer = useMutation({
    mutationFn: (eid: number) => api(`/lieux/${lieuId}/evenements-ponctuels/${eid}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["evenements-ponctuels", lieuId] }),
  });
  const supprimerBooth = useMutation({
    mutationFn: (bid: number) => api(`/lieux/${lieuId}/evenements-booth/${bid}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["evenements-booth", lieuId] }),
  });

  const maintenant = maintenantParis();
  const lignes: Ligne[] = [...liste.map((e) => ({ ...e, origine: "regie" as const })), ...booth.map((b) => ({ ...creneauBooth(b), booth: b }))];
  // Celui qui s'affiche en ce moment (null : le par défaut) ; de deux événements en cours, un seul s'affiche
  const actuel = affiche(lignes, maintenant);
  const defautAffiche = actuel === null;
  const q = sansAccents(recherche.trim());
  // La recherche porte sur tous les événements, terminés compris : les résultats restent rangés dans leur section
  const trouves = q ? lignes.filter((e) => sansAccents(`${e.nom} ${e.code}`).includes(q)) : lignes;
  const parDebut = (a: Ligne, b: Ligne) => instants(a).debut.localeCompare(instants(b).debut);
  // En cours : celui qui s'affiche d'abord ; à venir : le plus proche d'abord ; terminés : le plus récent d'abord
  const enCours = trouves
    .filter((e) => periode(e, maintenant) === "en-cours")
    .sort((a, b) => Number(b.id === actuel?.id) - Number(a.id === actuel?.id) || parDebut(a, b));
  const aVenir = trouves.filter((e) => periode(e, maintenant) === "a-venir").sort(parDebut);
  const termines = trouves.filter((e) => periode(e, maintenant) === "passe").sort((a, b) => parDebut(b, a));
  // Les terminés sont repliés (la liste ne fait que grandir), sauf pendant une recherche
  const terminesVisibles = terminesOuverts || Boolean(q);
  // Sans événement personnalisé, rien sous le par défaut ; pendant une recherche, seulement les sections qui ont un résultat
  const sections = !q && lignes.length > 0;
  const router = useRouter();
  // La ligne entière ouvre l'événement (sauf un clic sur un lien, un bouton ou le menu)
  const ouvrir = (ev: MouseEvent, page: string) => {
    if (!(ev.target as HTMLElement).closest("a, button, [role=menu]")) router.push(page);
  };
  const copier = (e: EvenementPonctuel) => setCopie({ eid: e.id, nom: e.nom, dateDebut: e.dateDebut, dateFin: e.dateFin, heureDebut: e.heureDebut, heureFin: e.heureFin });
  // À côté des dates : « En ce moment » pour celui qui s'affiche, par qui un événement en cours est masqué et quand il
  // reprend, ou le temps qui reste avant un événement à venir
  const moment = (e: Ligne) => {
    const p = periode(e, maintenant);
    if (p === "passe") return null;
    if (p === "a-venir") return <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 align-middle text-xs font-medium text-accent">{dansCombien(instants(e).debut, maintenant)}</span>;
    if (!actuel || e.id === actuel.id) return <EnCeMoment />;
    const retour = reprise(lignes, e, maintenant);
    return (
      <span className="mt-0.5 block text-xs text-warn-ink" title="De deux événements en cours, c'est celui qui commence le plus tard qui s'affiche">
        Masqué par « {actuel.nom} » · {retour ? `reprend le ${instantLisible(retour)}` : "ne reprend pas avant sa fin"}
      </span>
    );
  };

  return (
    <section className="carte p-5 sm:p-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3.5">
          <h2 className="text-lg font-semibold">Événements</h2>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            className="champ h-9 !w-60"
            placeholder="Chercher un nom ou un code…"
            aria-label="Chercher un événement"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
          />
          {peutModifier && (
            <button type="button" className="bouton h-9" aria-haspopup="dialog" onClick={() => setCreation(true)}>+ Nouvel événement</button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[50rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-2">
              <th className="px-3 py-3 font-medium">Événement</th>
              <th className="px-3 py-3 font-medium">Quand</th>
              <th className="px-3 py-3 font-medium">Tarifs</th>
              <th className="px-3 py-3 font-medium">Publication</th>
              <th className="px-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {!q && boothDefaut && (
              <tr
                className={LIGNE_DEFAUT}
                onClick={(ev) => peutModifier && !(ev.target as HTMLElement).closest("a, button, [role=menu]") && setBoothModifie(boothDefaut)}
              >
                <td className="rounded-l-lg px-3 py-2.5">
                  <PictoDefaut />
                  <span className="font-semibold text-ink">Par défaut</span>
                  <span className="ml-1.5 text-ink-2">· {boothDefaut.nom ?? "événement booth"}</span>
                  <span className={CODE} title="Code booth, chargé par la borne">{boothDefaut.code}</span>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <span className="text-ink-2" title="Affiché quand aucun événement personnalisé n'est programmé">Hors programmation</span>
                  {defautAffiche && <EnCeMoment surVert />}
                </td>
                <td className="px-3 py-2.5 text-ink-muted" title="Les tarifs sont ceux réglés dans booth">—</td>
                <td className="px-3 py-2.5">
                  <EtatBooth zip={boothDefaut.zip} />
                  {boothDefaut.zip?.actif ? (
                    <SurLesBornes code={boothDefaut.code} version={boothDefaut.zip.version} surMesureDepuis={boothDefaut.zip.publieLe} installations={installations.data} />
                  ) : (
                    <SurLesBornes code={boothDefaut.code} version={0} booth installations={installations.data} />
                  )}
                </td>
                <td className="w-10 rounded-r-lg px-2 py-2.5 text-right">
                  {(peutModifier || (boothDefaut.zip?.etat === "complete" && !boothDefaut.zipVerrouille)) && (
                    <MenuActions
                      libelle="Actions sur l'événement booth par défaut"
                      actions={[
                        ...(peutModifier ? [{ libelle: "Modifier", aide: "Code, nom, événement sur mesure", onClick: () => setBoothModifie(boothDefaut) }] : []),
                        ...(boothDefaut.zip?.etat === "complete" && !boothDefaut.zipVerrouille
                          ? [{ libelle: "Télécharger le zip", aide: `Version ${boothDefaut.zip.version} déposée dans la Régie`, onClick: () => recupererZip.mutate(boothDefaut.id) }]
                          : []),
                        ...(peutModifier
                          ? [
                              {
                                libelle: "Ne plus utiliser par défaut",
                                aide: "L'événement par défaut de la Régie reprend ; celui-ci retrouve ses dates",
                                onClick: () => retirerDefaut.mutate(boothDefaut.id),
                              },
                              {
                                libelle: "Supprimer",
                                danger: true,
                                onClick: () =>
                                  confirm(`Supprimer l'événement booth par défaut « ${boothDefaut.nom ?? boothDefaut.code} » ? L'événement par défaut de la Régie reprendra.`) &&
                                  supprimerBooth.mutate(boothDefaut.id),
                              },
                            ]
                          : []),
                      ]}
                    />
                  )}
                </td>
              </tr>
            )}
            {!q && (
              <tr className={boothDefaut ? LIGNE : LIGNE_DEFAUT} onClick={(ev) => ouvrir(ev, pageEvenement(lieuId))}>
                <td className="rounded-l-lg px-3 py-2.5 whitespace-nowrap">
                  <PictoDefaut enReserve={Boolean(boothDefaut)} />
                  <Link href={pageEvenement(lieuId)} className="font-semibold text-ink hover:text-accent">{boothDefaut ? "Par défaut de la Régie" : "Par défaut"}</Link>
                  {defaut.code && <span className={CODE} title="Code à taper sur la borne">{defaut.code}</span>}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {boothDefaut ? (
                    <span className="text-ink-muted" title="Il reprend dès que l'événement booth n'est plus le par défaut, ou si son zip sur mesure n'est plus disponible">
                      En réserve · remplacé par {boothDefaut.code}
                    </span>
                  ) : (
                    <>
                      <span className="text-ink-2" title="Affiché quand aucun événement personnalisé n'est programmé">Hors programmation</span>
                      {defautAffiche && <EnCeMoment surVert />}
                    </>
                  )}
                </td>
                <td className="px-3 py-2.5"><TarifsCourts grille={defaut.reglages.tarifs} herite={defaut.reglages.tarifs.herite} gratuit={defaut.reglages.tarifs.gratuit} /></td>
                <td className="px-3 py-2.5">
                  <PublicationDefaut d={defaut} />
                  {defaut.enregistre && <SurLesBornes code={defaut.code} version={defaut.version} installations={installations.data} />}
                </td>
                <td className="w-10 rounded-r-lg px-2 py-2.5 text-right">
                  {defaut.enregistre && (
                    <MenuActions
                      libelle="Actions sur l'événement par défaut"
                      actions={[
                        { libelle: "Galerie", aide: "Photos et vidéos des séances", href: `${pageEvenement(lieuId)}/galerie` },
                        ...(peutModifier
                          ? [
                              actionPublier({ eid: null, nom: "Événement par défaut", version: defaut.version, modifie: defaut.modifieDepuisPublication }),
                              { libelle: "Dupliquer", aide: "Mêmes cadres, tarifs et options", onClick: () => setCopie({ eid: null, nom: "Événement par défaut" }) },
                            ]
                          : []),
                      ]}
                    />
                  )}
                </td>
              </tr>
            )}
          </tbody>
          {/* Un corps de tableau par section : un espace, le bandeau de titre, puis les lignes dans le même cadre,
              sans alternance de teinte (le filet les sépare). Une section vide le dit dans son bandeau. */}
          {(["en-cours", "a-venir", "termines"] as const).map((cle) => {
            const s = { cle, ...SECTIONS[cle], lignes: cle === "en-cours" ? enCours : cle === "a-venir" ? aVenir : termines };
            if (!sections && s.lignes.length === 0) return null;
            const repliable = cle === "termines" && !q && s.lignes.length > 0;
            const montrees = cle === "termines" && !terminesVisibles ? [] : s.lignes;
            const entete = (
              <>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${s.teinte}`}><PictoSection cle={cle} /></span>
                <span className="text-sm font-semibold text-ink">{s.titre}</span>
                <span className={`tabular rounded-full px-2 py-0.5 text-xs font-semibold ${s.teinte}`}>{s.lignes.length}</span>
                {s.lignes.length === 0 && s.vide && <span className="text-sm font-normal text-ink-muted">{s.vide}</span>}
                {repliable && (
                  <span className="ml-auto flex items-center gap-1 text-xs font-medium text-accent group-hover:underline">
                    {terminesOuverts ? "Masquer" : "Afficher"}
                    <svg aria-hidden viewBox="0 0 16 16" className={`h-3 w-3 transition-transform ${terminesOuverts ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 6l4 4 4-4" />
                    </svg>
                  </span>
                )}
              </>
            );
            return (
              <tbody key={cle}>
                <tr aria-hidden className="bg-surface">
                  <td colSpan={COLONNES} className="h-4 p-0" />
                </tr>
                <tr className="bg-surface">
                  <th
                    colSpan={COLONNES}
                    scope="colgroup"
                    className={`border border-line bg-[var(--row-alt)] px-3 py-2 text-left font-normal ${montrees.length > 0 ? "rounded-t-lg" : "rounded-lg"}`}
                  >
                    {repliable ? (
                      <button type="button" className="group flex w-full items-center gap-2.5 text-left" aria-expanded={terminesOuverts} onClick={() => setTerminesOuverts(!terminesOuverts)}>
                        {entete}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2.5">{entete}</div>
                    )}
                  </th>
                </tr>
                {montrees.map((e) => {
                  const p = periode(e, maintenant);
                  // Celui qui s'affiche a un fond vert léger, les autres le fond du bloc
                  const alAffiche = p === "en-cours" && e.id === actuel?.id;
                  const ligne = `${LIGNE_SECTION} ${alAffiche ? "bg-ok-bg/40 hover:bg-ok-bg/70" : "bg-surface hover:bg-[var(--row-hover)]"}`;
                  const nom = `font-medium ${cle === "termines" ? "text-ink-2" : "text-ink"}`;
                  if (e.origine === "booth") {
                    const b = e.booth;
                    return (
                      <tr key={e.id} className={ligne} onClick={(ev) => peutModifier && !(ev.target as HTMLElement).closest("a, button, [role=menu]") && setBoothModifie(b)}>
                        <td className="px-3 py-2.5">
                          <span className={nom}>{e.nom}</span>
                          <span className={CODE} title="Code booth, chargé par la borne">{e.code}</span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="tabular">{duAu(e)}</span>
                          {moment(e)}
                        </td>
                        <td className="px-3 py-2.5 text-ink-muted" title="Les tarifs sont ceux réglés dans booth">—</td>
                        <td className="px-3 py-2.5">
                          <EtatBooth zip={b.zip} />
                          {p !== "passe" &&
                            (b.zip?.actif ? (
                              <SurLesBornes code={e.code} version={b.zip.version} surMesureDepuis={b.zip.publieLe} installations={installations.data} />
                            ) : (
                              <SurLesBornes code={e.code} version={0} booth installations={installations.data} />
                            ))}
                        </td>
                        <td className="w-10 px-2 py-2.5 text-right">
                          {(peutModifier || (b.zip?.etat === "complete" && !b.zipVerrouille)) && (
                            <MenuActions
                              libelle={`Actions sur ${e.nom}`}
                              actions={[
                                ...(peutModifier ? [{ libelle: "Modifier", aide: "Code, nom, dates, événement sur mesure", onClick: () => setBoothModifie(b) }] : []),
                                ...(b.zip?.etat === "complete" && !b.zipVerrouille
                                  ? [{ libelle: "Télécharger le zip", aide: `Version ${b.zip.version} déposée dans la Régie`, onClick: () => recupererZip.mutate(b.id) }]
                                  : []),
                                ...(peutModifier
                                  ? [
                                      { libelle: "Utiliser comme événement par défaut", aide: "Tourne hors programmation, à la place du par défaut de la Régie", onClick: () => setBoothVersDefaut(b) },
                                      { libelle: "Supprimer", danger: true, onClick: () => confirm(`Retirer le créneau booth « ${e.nom} » de la programmation ?`) && supprimerBooth.mutate(b.id) },
                                    ]
                                  : []),
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={e.id} className={ligne} onClick={(ev) => ouvrir(ev, pageEvenement(lieuId, e.id))}>
                      <td className="px-3 py-2.5">
                        <Link href={pageEvenement(lieuId, e.id)} className={`${nom} hover:text-accent`}>{e.nom}</Link>
                        <span className={CODE} title="Code à taper sur la borne">{e.code}</span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="tabular">{duAu(e)}</span>
                        {moment(e)}
                      </td>
                      <td className="px-3 py-2.5"><TarifsCourts grille={e.tarifs} herite={e.tarifsHerites} gratuit={e.gratuit} /></td>
                      <td className="px-3 py-2.5">
                        <Publication e={e} maintenant={maintenant} />
                        {p !== "passe" && <SurLesBornes code={e.code} version={e.version} installations={installations.data} />}
                      </td>
                      <td className="w-10 px-2 py-2.5 text-right">
                        <MenuActions
                          libelle={`Actions sur ${e.nom}`}
                          actions={[
                            { libelle: "Galerie", aide: "Photos et vidéos des séances", href: `${pageEvenement(lieuId, e.id)}/galerie` },
                            ...(peutModifier
                              ? [
                                  actionPublier({ eid: e.id, nom: e.nom, version: e.version, modifie: e.modifieDepuisPublication }),
                                  { libelle: "Dupliquer", aide: "Mêmes cadres, tarifs et options", onClick: () => copier(e) },
                                  { libelle: "Utiliser comme événement par défaut", aide: "Le par défaut reprend son contenu et garde son code", onClick: () => setVersDefaut(e) },
                                  {
                                    libelle: "Supprimer",
                                    danger: true,
                                    onClick: () => confirm(`Supprimer l'événement « ${e.nom} » et ses cadres ? Son code ne fonctionnera plus.`) && supprimer.mutate(e.id),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      {/* Sans événement personnalisé, rien sous l'événement par défaut : ni intitulé ni phrase. Une phrase
          seulement quand une recherche ne donne rien. */}
      {q && trouves.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">Aucun événement ne correspond à cette recherche.</p>}
      {supprimer.error && <div className="mt-3"><Erreur erreur={supprimer.error} /></div>}
      {supprimerBooth.error && <div className="mt-3"><Erreur erreur={supprimerBooth.error} /></div>}
      {retirerDefaut.error && <div className="mt-3"><Erreur erreur={retirerDefaut.error} /></div>}
      {publier.error && <div className="mt-3"><Erreur erreur={publier.error} /></div>}
      {recupererZip.error && <div className="mt-3"><Erreur erreur={recupererZip.error} /></div>}

      <Modale titre={copie ? `Dupliquer « ${copie.nom} »` : "Dupliquer"} ouverte={copie !== null} onFermer={() => setCopie(null)}>
        {/* Clé : un formulaire neuf, prérempli, pour chaque événement copié */}
        {copie && <FormNouvelEvenement key={`${copie.eid}`} lieuId={lieuId} source={copie} onAnnuler={() => setCopie(null)} />}
      </Modale>
      <Modale titre="Nouvel événement" ouverte={creation} onFermer={() => setCreation(false)}>
        {creation && <FormNouveau lieuId={lieuId} onAnnuler={() => setCreation(false)} bornes={bornesLieu} />}
      </Modale>
      <Modale titre={boothModifie ? `Créneau booth ${boothModifie.code}` : "Créneau booth"} ouverte={boothModifie !== null} onFermer={() => setBoothModifie(null)}>
        {boothModifie && <FormEvenementBooth key={boothModifie.id} lieuId={lieuId} booth={boothModifie} bornes={bornesLieu} onAnnuler={() => setBoothModifie(null)} />}
      </Modale>
      <Modale
        titre={boothVersDefaut ? `« ${boothVersDefaut.nom ?? boothVersDefaut.code} » comme événement par défaut` : "Événement par défaut"}
        ouverte={boothVersDefaut !== null}
        onFermer={() => setBoothVersDefaut(null)}
      >
        {boothVersDefaut && <BoothParDefaut key={boothVersDefaut.id} lieuId={lieuId} booth={boothVersDefaut} onFermer={() => setBoothVersDefaut(null)} />}
      </Modale>
      <Modale titre={versDefaut ? `« ${versDefaut.nom} » comme événement par défaut` : "Événement par défaut"} ouverte={versDefaut !== null} onFermer={() => setVersDefaut(null)}>
        {versDefaut && <DevenirDefaut key={versDefaut.id} lieuId={lieuId} e={versDefaut} onFermer={() => setVersDefaut(null)} />}
      </Modale>
    </section>
  );
}
