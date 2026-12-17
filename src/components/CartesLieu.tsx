"use client";

import Link from "next/link";
import { useDeferredValue, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs, type LieuListe } from "@/lib/api";
import { dateHeure, euros, jour, nombre } from "@/lib/format";
import { STATUTS_PAIEMENT } from "@/components/RecapCommande";
import { Gate, useDroits } from "@/lib/perms";
import { estCompteClient } from "@/lib/auth";
import { Kpi } from "@/components/Kpi";
import { Badge, Chargement, EnTete, Erreur, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { PacksRecharge, usePacks } from "@/components/PacksRecharge";
import { ChoixLieu } from "@/components/ChoixLieu";
import { centimes, ChampValidite, ChampZone, ChoixOrigine, EFFETS, lireValidite, MOTIFS, type Motif, ORIGINES, saisieEuros, texteDuree, type Effet, type Origine, type UniteValidite, type Validite, type Zone, ZONES } from "@/components/cartesLieuCommun";
import { EvolutionCartes } from "@/components/EvolutionCartes";
import { AssocierCartes, LotsCartesLieu, type Lot } from "@/components/LotsCartesLieu";

// Cartes sans contact du lieu (Mifare, avenant du 23/11/2026), page « Cartes du lieu » et onglet « Cartes » de la fiche
// du lieu (lieuFixe). Cartes sans contact du lieu : la borne lit l'UID de la carte, la Régie décide
// (carte connue, lieu, validité, tarifs, plafond de la nuit, solde) et débite le solde ou offre les tirages.

export type Etat = "stock" | "a_activer" | "active" | "expiree" | "desactivee";
export const ETATS: Record<Etat, { libelle: string; ton: "ok" | "warn" | "neutre" | "crit" }> = {
  stock: { libelle: "En stock", ton: "warn" },
  // Mode B : confiée au lieu, refusée aux bornes tant que le personnel ne l'a pas activée
  a_activer: { libelle: "À activer", ton: "warn" },
  active: { libelle: "Active", ton: "ok" },
  expiree: { libelle: "Expirée", ton: "neutre" },
  desactivee: { libelle: "Désactivée", ton: "crit" },
};

const RAISONS: Record<string, string> = {
  INCONNUE: "Carte inconnue",
  DESACTIVEE: "Carte désactivée",
  EXPIREE: "Carte expirée",
  LIEU: "Borne d'un autre lieu",
  MONTANT: "Montant au-dessus des tarifs",
  PLAFOND: "Plafond de la nuit atteint",
  SOLDE_INSUFFISANT: "Solde insuffisant",
  ANNULEE: "Annulée avant l'utilisation",
};
const ANNULATIONS: Record<string, string> = {
  tirage_non_sorti: "tirage pas sorti",
  sans_reponse: "la borne n'a pas eu la réponse",
  reponse_invalide: "réponse illisible pour la borne",
  reponse_tardive: "réponse arrivée trop tard",
  arret_borne: "borne arrêtée pendant la vente",
};

export interface Carte {
  id: number;
  /** Vide pour un compte client : l'UID n'est jamais montré au lieu */
  uid: string | null;
  /** Numéro imprimé au dos : SZ-004127 */
  numero: string;
  lot: { id: number; nom: string } | null;
  libelle: string | null;
  effet: Effet;
  soldeCents: number;
  /** Part du solde venue d'un crédit offert ou de test */
  soldeOffertCents: number;
  /** Mode F : tirages restants du forfait (vide : pas de forfait) */
  tiragesRestants: number | null;
  zone: Zone;
  plafondJourCents: number | null;
  plafondJourTirages: number | null;
  plafondJourUtilisations: number | null;
  expireLe: string | null;
  /** Validité relative : durée réglée, départ (vide tant qu'elle n'a pas commencé), dernière nuit */
  validite: Validite | null;
  validiteDebutLe: string | null;
  validiteFinLe: string | null;
  /** Fin effective : la plus proche de expireLe et de validiteFinLe */
  finValidite: string | null;
  /** Mode B : carte à activer par le lieu, valeur créditée à l'activation */
  activationRequise: boolean;
  valeurActivationCents: number;
  origineActivation: Origine | null;
  activeeLe: string | null;
  desactiveLe: string | null;
  notes: string | null;
  /** Vide : carte en stock, refusée par toutes les bornes */
  lieu: { id: number; enseigne: string } | null;
  creeLe: string;
  etat: Etat;
}

interface Ligne extends Carte {
  nbUtilisations: number;
  derniereUtilisation: string | null;
}

interface Inconnue {
  uid: string;
  typeCarte: string | null;
  presentations: number;
  derniere: string;
  borne: { id: number; identifiant: string };
  lieu: { id: number; enseigne: string } | null;
}

const tirages = (n: number) => `${nombre(n)} tirage${n > 1 ? "s" : ""}`;

// Plafonds par nuit d'exploitation : de 12 h à 12 h, heure de Paris (une soirée qui passe minuit compte pour une nuit)
const plafond = (c: Pick<Carte, "effet" | "plafondJourCents" | "plafondJourTirages" | "plafondJourUtilisations">) => {
  const p = [
    c.effet === "DEBITE" && c.plafondJourCents != null ? euros(c.plafondJourCents) : null,
    c.effet === "OFFERT" && c.plafondJourTirages != null ? `${c.plafondJourTirages} tirage${c.plafondJourTirages > 1 ? "s" : ""}` : null,
    c.plafondJourUtilisations != null ? `${c.plafondJourUtilisations} utilisation${c.plafondJourUtilisations > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  return p.length ? `${p.join(", ")} par nuit` : null;
};

interface StatsCartes {
  cartes: { total: number; actives: number; desactivees: number; utilisees: number; aActiver: number; activees: number };
  credit: { vendu: number; offert: number; test: number; sansOrigine: number; consomme: number; consommeOffert: number; restant: number; restantOffert: number };
  horsLieu: { ailleursCents: number; ailleurs: number; exterieuresCents: number; exterieures: number };
  tirages: { payes: number; offerts: number; utilisations: number; restantsForfait: number };
}

/**
 * Chiffres des cartes d'un lieu (avenant « gestion des cartes », § 3 : argument de vente). Le crédit est compté une fois,
 * quand il est vendu ; son utilisation à la borne est une consommation.
 */
function ChiffresCartes({ lieuId }: { lieuId: number }) {
  const { data: s, error } = useQuery({ queryKey: ["cartes-lieu", "stats", lieuId], queryFn: () => api<StatsCartes>(`/cartes-lieu/stats${qs({ lieuId })}`) });
  if (error) return <Erreur erreur={error} />;
  if (!s) return <Chargement />;
  const offertTest = s.credit.offert + s.credit.test;
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi
        libelle="Cartes du lieu"
        valeur={nombre(s.cartes.total)}
        courant={s.cartes.total}
        detail={`${nombre(s.cartes.actives)} active${s.cartes.actives > 1 ? "s" : ""}, ${nombre(s.cartes.utilisees)} utilisée${s.cartes.utilisees > 1 ? "s" : ""} au moins une fois${s.cartes.aActiver ? `, ${nombre(s.cartes.aActiver)} à activer` : ""}${s.cartes.desactivees ? `, ${nombre(s.cartes.desactivees)} désactivée${s.cartes.desactivees > 1 ? "s" : ""}` : ""}`}
      />
      <Kpi
        libelle="Crédit vendu"
        valeur={euros(s.credit.vendu)}
        courant={s.credit.vendu}
        detail={[offertTest ? `${euros(offertTest)} offert ou test, hors CA` : null, s.credit.sansOrigine ? `${euros(s.credit.sansOrigine)} sans origine (avant le 08/12/2026)` : null].filter(Boolean).join(" · ") || "Seul le crédit vendu entre dans le CA"}
      />
      <Kpi libelle="Crédit consommé aux bornes" valeur={euros(s.credit.consomme)} courant={s.credit.consomme} detail={[`${nombre(s.tirages.payes)} tirage${s.tirages.payes > 1 ? "s" : ""} payé${s.tirages.payes > 1 ? "s" : ""} par carte`, s.credit.consommeOffert ? `dont ${euros(s.credit.consommeOffert)} de crédit offert` : null, s.horsLieu.exterieures ? `dont ${euros(s.horsLieu.exterieuresCents)} par ${nombre(s.horsLieu.exterieures)} passage${s.horsLieu.exterieures > 1 ? "s" : ""} de cartes d'autres lieux` : null, s.horsLieu.ailleurs ? `cartes du lieu utilisées ailleurs : ${euros(s.horsLieu.ailleursCents)} (${nombre(s.horsLieu.ailleurs)} passage${s.horsLieu.ailleurs > 1 ? "s" : ""})` : null].filter(Boolean).join(" · ")} />
      <Kpi
        libelle="Crédit restant"
        valeur={euros(s.credit.restant)}
        courant={s.credit.restant}
        detail={[s.credit.restantOffert ? `dont ${euros(s.credit.restantOffert)} de crédit offert` : null, s.tirages.offerts ? `${nombre(s.tirages.offerts)} tirage${s.tirages.offerts > 1 ? "s" : ""} offert${s.tirages.offerts > 1 ? "s" : ""} par carte (personnel, forfaits)` : null, s.tirages.restantsForfait ? `${tirages(s.tirages.restantsForfait)} restant${s.tirages.restantsForfait > 1 ? "s" : ""} sur les forfaits` : null].filter(Boolean).join(" · ") || "Sur les cartes actives du lieu"}
      />
    </div>
  );
}

export function Cartes({ lieuFixe }: { lieuFixe?: number } = {}) {
  // Compte client : les cartes de ses lieux en lecture ; ni lots, ni stock, ni entrée de cartes
  const client = estCompteClient();
  const [vue, setVue] = useState<"cartes" | "lots" | "recharge">("cartes");
  const [associer, setAssocier] = useState(false);
  const [activer, setActiver] = useState(false);
  const [q, setQ] = useState("");
  const [lieuId, setLieuId] = useState(lieuFixe ? String(lieuFixe) : "");
  const [lotId, setLotId] = useState("");
  const [etat, setEtat] = useState("");
  const [page, setPage] = useState(1);
  const [formulaire, setFormulaire] = useState<{ carte?: Carte; uid?: string; lieuId?: number } | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const changer = <T,>(maj: (v: T) => void) => (v: T) => {
    maj(v);
    setPage(1);
  };
  const recherche = useDeferredValue(q.trim());
  const query = qs({ q: recherche || undefined, lieuId: lieuId || undefined, lotId: lotId || undefined, etat: etat || undefined, page });
  const { data, error, isPending, isFetching } = useQuery({
    queryKey: ["cartes-lieu", query],
    queryFn: () => api<{ total: number; page: number; parPage: number; lignes: Ligne[] }>(`/cartes-lieu${query}`),
    placeholderData: keepPreviousData,
  });
  const inconnues = useQuery({
    queryKey: ["cartes-lieu", "inconnues", lieuId],
    queryFn: () => api<Inconnue[]>(`/cartes-lieu/inconnues${qs({ lieuId: lieuId || undefined })}`),
  });
  const lieux = useQuery({ queryKey: ["lieux", "cartes"], queryFn: () => api<LieuListe[]>("/lieux?statut="), staleTime: 5 * 60_000 });
  const lots = useQuery({ queryKey: ["cartes-lieu", "lots"], queryFn: () => api<Lot[]>("/cartes-lieu/lots"), enabled: !client });
  // Recharge en ligne (mode C) : onglet seulement si Stripe est configuré sur l'API
  const packs = usePacks(!client && !lieuFixe);
  const rechargeEnLigne = !!packs.data?.stripeActif;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.parPage)) : 1;

  const a = useDroits();
  const actions = (
    <div className="flex flex-wrap gap-2">
      {(a("cartes_lieu.activer") || a("cartes_lieu.edit")) && (
        <Link className="bouton-second" href="/cartes-lieu/activer">Activer une carte</Link>
      )}
      {a("cartes_lieu.edit") && !client && (
        <>
          {lieuFixe && <button type="button" className="bouton-second" onClick={() => setActiver(true)}>Activer un lot</button>}
          <button type="button" className="bouton-second" onClick={() => setAssocier(true)}>{lieuFixe ? "Associer des cartes" : "Confier à un lieu"}</button>
          <button type="button" className="bouton" onClick={() => setFormulaire(lieuFixe ? { lieuId: lieuFixe } : {})}>Enregistrer une carte</button>
        </>
      )}
    </div>
  );

  return (
    <>
      {lieuFixe ? (
        <>
          <ChiffresCartes lieuId={lieuFixe} />
          <EvolutionCartes lieuId={lieuFixe} />
          <div className="mb-4 flex justify-end">{actions}</div>
        </>
      ) : (
      <>
      <EnTete
        titre="Cartes du lieu"
        sousTitre="Cartes sans contact (Mifare) acceptées par les bornes à la place d'une carte bancaire : elles débitent un solde ou offrent les tirages. Un clic sur une carte montre son historique."
        actions={vue === "cartes" && actions}
      />

      {!client && (
      <div className="mb-4 flex gap-1" role="group" aria-label="Vue">
        {([["cartes", "Cartes"], ["lots", "Lots"], ...(rechargeEnLigne && !lieuFixe ? [["recharge", "Recharge en ligne"] as const] : [])] as const).map(([k, libelle]) => (
          <button key={k} type="button" onClick={() => setVue(k)} className={`rounded-md px-3 py-2 text-sm ${vue === k ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-2"}`}>
            {libelle}
          </button>
        ))}
      </div>
      )}
      </>
      )}

      {vue === "recharge" && rechargeEnLigne && !lieuFixe ? (
        <PacksRecharge />
      ) : vue === "lots" && !lieuFixe ? (
        <LotsCartesLieu
          lieux={lieux.data ?? []}
          onVoirCartes={(id) => {
            setLotId(String(id));
            setLieuId("");
            setEtat("");
            setQ("");
            setPage(1);
            setVue("cartes");
          }}
        />
      ) : (
      <>

      <div className="mb-4 flex flex-wrap items-end justify-end gap-3">
        <label className="block w-full sm:w-48">
          <span className="etiquette">Numéro, UID ou nom</span>
          <input className="champ" placeholder="SZ-004127, 04A1B2C3…" value={q} onChange={(e) => changer(setQ)(e.target.value)} />
        </label>
        {!lieuFixe && (
          <div className="block w-full sm:w-48">
            <span className="etiquette">Lieu</span>
            <ChoixLieu id="cartes-lieu" lieux={lieux.data ?? []} valeur={lieuId} onChange={changer(setLieuId)} tous="Tous" />
          </div>
        )}
        {!client && (
        <label className="block w-full sm:w-48">
          <span className="etiquette">Lot</span>
          <select className="champ" value={lotId} onChange={(e) => changer(setLotId)(e.target.value)}>
            <option value="">Tous</option>
            {(lots.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
          </select>
        </label>
        )}
        <label className="block w-full sm:w-48">
          <span className="etiquette">État</span>
          <select className="champ" value={etat} onChange={(e) => changer(setEtat)(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(ETATS).filter(([k]) => !lieuFixe || k !== "stock").map(([k, e]) => <option key={k} value={k}>{e.libelle}</option>)}
          </select>
        </label>
      </div>

      {!client && !lieuFixe && <MessagesInvites onCarte={setDetail} />}

      {inconnues.data && inconnues.data.length > 0 && (
        <div className="carte mb-4 p-4 text-sm">
          <h2 className="font-medium">Cartes présentées mais pas encore enregistrées</h2>
          <p className="mb-2 text-xs text-ink-2">
            Pour enregistrer une nouvelle carte, présentez-la une fois à une borne du lieu : elle apparaît ici (30 derniers jours) avec son UID.
          </p>
          <table className="w-full">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="py-1.5 pr-3 font-medium">UID</th>
                <th className="py-1.5 pr-3 font-medium">Dernière présentation</th>
                <th className="py-1.5 pr-3 font-medium">Borne · lieu</th>
                <th className="py-1.5 pr-3 text-right font-medium">Fois</th>
                <th />
              </tr>
            </thead>
            <tbody className="tabular">
              {inconnues.data.map((i) => (
                <tr key={i.uid} className="border-t border-line">
                  <td className="py-1.5 pr-3 font-mono">{i.uid}</td>
                  <td className="py-1.5 pr-3">{dateHeure(i.derniere)}</td>
                  <td className="py-1.5 pr-3">{i.borne.identifiant}{i.lieu ? ` · ${i.lieu.enseigne}` : ""}</td>
                  <td className="py-1.5 pr-3 text-right">{nombre(i.presentations)}</td>
                  <td className="py-1.5 text-right">
                    <Gate perm="cartes_lieu.edit">
                      {!client && (
                        <button type="button" className="text-accent hover:underline" onClick={() => setFormulaire({ uid: i.uid, lieuId: i.lieu?.id })}>
                          Enregistrer
                        </button>
                      )}
                    </Gate>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <p className="mb-3 text-sm">
          <strong className="tabular">{nombre(data.total)}</strong> carte{data.total > 1 ? "s" : ""}
          {isFetching ? " · mise à jour…" : ""}
        </p>
      )}
      {error && <Erreur erreur={error} />}
      {isPending && !error && <Chargement />}
      {data && !data.lignes.length && <Vide>Aucune carte ne correspond. « Enregistrer une carte » pour en ajouter une.</Vide>}
      {data && data.lignes.length > 0 && (
        <div className="carte overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="px-4 py-3 font-medium">Carte</th>
                <th className="px-4 py-3 font-medium">Effet</th>
                <th className="px-4 py-3 text-right font-medium">Solde</th>
                <th className="px-4 py-3 font-medium">Lieu</th>
                <th className="px-4 py-3 font-medium">Plafond</th>
                <th className="px-4 py-3 font-medium">Expire le</th>
                <th className="px-4 py-3 font-medium">Dernière utilisation</th>
                <th className="px-4 py-3 font-medium">État</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {data.lignes.map((c) => (
                <tr
                  key={c.id}
                  className="cursor-pointer border-t border-line hover:bg-surface-2"
                  onClick={() => setDetail(c.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setDetail(c.id)}
                  aria-label={`Détail de la carte ${c.numero}`}
                >
                  <td className="px-4 py-2.5">
                    <span className="font-mono">{c.numero}</span>
                    {c.libelle && <span className="ml-2">{c.libelle}</span>}
                    {(c.uid || c.lot) && <span className="block font-mono text-xs text-ink-muted">{[c.uid, c.lot?.nom].filter(Boolean).join(" · ")}</span>}
                  </td>
                  <td className="px-4 py-2.5">{EFFETS[c.effet]}</td>
                  <td className="px-4 py-2.5 text-right">{c.effet === "DEBITE" ? euros(c.soldeCents) : c.tiragesRestants != null ? tirages(c.tiragesRestants) : "—"}</td>
                  <td className="px-4 py-2.5">{c.lieu?.enseigne ?? <span className="text-ink-muted">En stock</span>}</td>
                  <td className="px-4 py-2.5 text-ink-2">{plafond(c) ?? "—"}</td>
                  <td className="px-4 py-2.5">
                    {c.finValidite ? jour(c.finValidite) : "—"}
                    {c.validite && !c.validiteDebutLe && <span className="block text-xs text-ink-muted">{texteDuree(c.validite)}, pas commencée</span>}
                  </td>
                  <td className="px-4 py-2.5 text-ink-2">
                    {c.derniereUtilisation ? dateHeure(c.derniereUtilisation) : "—"}
                    {c.nbUtilisations > 0 && <span className="block text-xs">{nombre(c.nbUtilisations)} utilisation{c.nbUtilisations > 1 ? "s" : ""}</span>}
                  </td>
                  <td className="px-4 py-2.5"><Badge ton={ETATS[c.etat].ton}>{ETATS[c.etat].libelle}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-2 text-sm">
          <button type="button" className="bouton-second !py-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Précédentes</button>
          <span className="text-ink-2 tabular">Page {page} / {pages}</span>
          <button type="button" className="bouton-second !py-1" disabled={page >= pages} onClick={() => setPage(page + 1)}>Suivantes →</button>
        </div>
      )}
      </>
      )}

      <Modale titre={lieuFixe ? "Associer des cartes en stock au lieu" : "Confier des cartes en stock à un lieu"} ouverte={associer} onFermer={() => setAssocier(false)}>
        <p className="mb-3 text-sm text-ink-2">
          {lieuFixe ? "Un lot entier ou une plage de numéros imprimés. " : "Une plage de numéros imprimés. Pour un lot entier, passez par l'onglet « Lots ». "}
          Une carte déjà à un autre lieu est refusée : remettez-la d&apos;abord en stock depuis sa fiche.
        </p>
        {associer && <AssocierCartes lieux={lieux.data ?? []} lieuFixe={lieuFixe} lots={lieuFixe ? (lots.data ?? []) : undefined} />}
      </Modale>

      {lieuFixe && (
        <Modale titre="Activer des cartes du lieu" ouverte={activer} onFermer={() => setActiver(false)}>
          <p className="mb-3 text-sm text-ink-2">
            Les cartes à activer d&apos;un lot ou d&apos;une plage de numéros, déjà associées à ce lieu, sont activées d&apos;un coup : leur valeur prévue est créditée et entre dans le CA.
          </p>
          {activer && <ActiverLot lieuId={lieuFixe} lots={lots.data ?? []} />}
        </Modale>
      )}

      <Modale titre={formulaire?.carte ? "Modifier la carte" : "Enregistrer une carte"} ouverte={formulaire !== null} onFermer={() => setFormulaire(null)}>
        {formulaire && (
          <FormulaireCarte
            lieux={lieux.data ?? []}
            carte={formulaire.carte}
            uidInitial={formulaire.uid}
            lieuInitial={formulaire.lieuId}
            onFermer={() => setFormulaire(null)}
            onFini={(id) => {
              setFormulaire(null);
              setDetail(id);
            }}
          />
        )}
      </Modale>
      <Modale titre="Carte du lieu" large ouverte={detail !== null && formulaire === null} onFermer={() => setDetail(null)}>
        {detail !== null && <DetailCarte id={detail} onModifier={(carte) => setFormulaire({ carte })} onCarte={setDetail} />}
      </Modale>
    </>
  );
}

// Enregistrer à la chaîne (avenant « gestion des cartes » du 07/12/2026, § 0 point 2) : à la création, la fenêtre reste
// ouverte, l'UID se vide et reprend le focus, les autres champs restent. Un lecteur USB tape l'UID suivi d'Entrée : une
// pile de cartes s'enregistre sans toucher la souris. En modification, la fenêtre se ferme sur la fiche de la carte.
function FormulaireCarte({
  lieux,
  carte,
  uidInitial,
  lieuInitial,
  onFini,
  onFermer,
}: {
  lieux: LieuListe[];
  carte?: Carte;
  uidInitial?: string;
  lieuInitial?: number;
  onFini: (id: number) => void;
  onFermer: () => void;
}) {
  const client = useQueryClient();
  const champUid = useRef<HTMLInputElement>(null);
  const [serie, setSerie] = useState<{ id: number; uid: string }[]>([]);
  const [origineSolde, setOrigineSolde] = useState<Origine | "">("");
  const [uid, setUid] = useState(carte?.uid ?? uidInitial ?? "");
  const [libelle, setLibelle] = useState(carte?.libelle ?? "");
  const [lieuId, setLieuId] = useState(String(carte?.lieu?.id ?? lieuInitial ?? ""));
  const [effet, setEffet] = useState<Effet>(carte?.effet ?? "DEBITE");
  const [solde, setSolde] = useState("");
  const [aActiver, setAActiver] = useState(false);
  // Mode F : forfait de tirages (carte de tirages offerts), et prix s'il est vendu
  const [forfait, setForfait] = useState("");
  const [prixForfait, setPrixForfait] = useState("");
  const [plafondEuros, setPlafondEuros] = useState(saisieEuros(carte?.plafondJourCents ?? null));
  const [plafondTirages, setPlafondTirages] = useState(carte?.plafondJourTirages != null ? String(carte.plafondJourTirages) : "");
  const [plafondUtilisations, setPlafondUtilisations] = useState(carte?.plafondJourUtilisations != null ? String(carte.plafondJourUtilisations) : "");
  const [expireLe, setExpireLe] = useState(carte?.expireLe ?? "");
  const [duree, setDuree] = useState(carte?.validite ? String(carte.validite.duree) : "");
  const [unite, setUnite] = useState<UniteValidite>(carte?.validite?.unite ?? "MOIS");
  const [zone, setZone] = useState<Zone>(carte?.zone ?? "LIEU");
  const [notes, setNotes] = useState(carte?.notes ?? "");
  const [erreurSaisie, setErreurSaisie] = useState<string | null>(null);
  const enregistrer = useMutation({
    mutationFn: (corps: Record<string, unknown>) =>
      carte
        ? api(`/cartes-lieu/${carte.id}`, { method: "PATCH", json: corps }).then(() => ({ id: carte.id }))
        : api<{ id: number; uid: string }>("/cartes-lieu", { method: "POST", json: corps }),
    onSuccess: (r) => {
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      if (carte) return onFini(r.id);
      const enregistre = (r as { uid?: string }).uid ?? uid.toUpperCase();
      setSerie((s) => [{ id: r.id, uid: enregistre }, ...s]);
      setUid("");
      champUid.current?.focus();
    },
    // Doublon ou UID refusé : l'UID reste sélectionné, la carte suivante passée au lecteur le remplace
    onError: () => champUid.current?.select(),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const plafondCents = effet === "DEBITE" && plafondEuros.trim() ? centimes(plafondEuros) : null;
        const soldeCents = !carte && effet === "DEBITE" && solde.trim() ? centimes(solde) : 0;
        if ((effet === "DEBITE" && plafondEuros.trim() && !plafondCents) || soldeCents === null || soldeCents < 0) {
          setErreurSaisie("Montant invalide : saisissez par exemple 20 ou 6,50.");
          return;
        }
        if (soldeCents && !origineSolde) {
          setErreurSaisie(`Indiquez l'origine ${aActiver ? "de la valeur" : "du solde de départ"} : vendu, offert ou test.`);
          return;
        }
        const tiragesForfait = !carte && effet === "OFFERT" && forfait.trim() ? Number(forfait) : null;
        if (tiragesForfait != null && (!Number.isInteger(tiragesForfait) || tiragesForfait < 1)) {
          setErreurSaisie("Forfait invalide : un nombre de tirages, 1 ou plus.");
          return;
        }
        const prixForfaitCents = tiragesForfait && origineSolde === "VENDU" ? centimes(prixForfait) : null;
        if (tiragesForfait && !origineSolde) {
          setErreurSaisie("Indiquez l'origine du forfait : vendu, offert ou test.");
          return;
        }
        if (tiragesForfait && origineSolde === "VENDU" && prixForfaitCents == null) {
          setErreurSaisie("Indiquez le prix du forfait vendu, par exemple 15 : il entre dans le CA.");
          return;
        }
        const validite = lireValidite(duree, unite);
        if (validite === "invalide") {
          setErreurSaisie("Durée de validité invalide : 1 à 120 mois, ou 1 à 3 650 nuits.");
          return;
        }
        setErreurSaisie(null);
        enregistrer.mutate({
          ...(carte
            ? {}
            : { uid, soldeInitialCents: soldeCents, origineSolde: soldeCents || tiragesForfait ? origineSolde : null, activationRequise: aActiver, tiragesForfait, prixForfaitCents }),
          libelle: libelle.trim() || null,
          lieuId: lieuId ? Number(lieuId) : null,
          effet,
          plafondJourCents: plafondCents,
          plafondJourTirages: effet === "OFFERT" && plafondTirages ? Number(plafondTirages) : null,
          plafondJourUtilisations: plafondUtilisations ? Number(plafondUtilisations) : null,
          expireLe: expireLe || null,
          validite,
          zone,
          notes: notes.trim() || null,
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="etiquette">UID de la carte *</span>
          <input
            ref={champUid}
            className="champ font-mono uppercase"
            required
            autoFocus={!carte}
            disabled={!!carte}
            placeholder="04A1B2C3"
            pattern="[0-9A-Fa-f: -]{8,29}"
            title="Hexadécimal, 8, 14 ou 20 caractères"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="etiquette">Nom</span>
          <input className="champ" maxLength={120} placeholder="Carte VIP, Personnel bar…" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
        </label>
      </div>
      {carte?.lieu ? (
        // Le lieu d'une carte ne change que depuis le stock (avenant « gestion des cartes », § 3), geste tracé
        <p className="text-sm">
          <span className="etiquette">Lieu</span>
          {carte.lieu.enseigne} <span className="text-xs text-ink-2">· pour la confier à un autre lieu, remettez-la d&apos;abord en stock depuis sa fiche.</span>
        </p>
      ) : (
        <div className="block">
          <span className="etiquette">Lieu *</span>
          <ChoixLieu id="carte-lieu" lieux={lieux} valeur={lieuId} onChange={setLieuId} tous={carte ? "En stock (refusée par toutes les bornes)" : "Choisir un lieu"} />
        </div>
      )}

      <fieldset className="space-y-2">
        <legend className="etiquette">Effet *</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="effet" checked={effet === "DEBITE"} onChange={() => setEffet("DEBITE")} /> Débite un solde (carte prépayée, compte)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="effet" checked={effet === "OFFERT"} onChange={() => setEffet("OFFERT")} /> Tirages offerts (personnel, carte cadeau)
        </label>
      </fieldset>

      {!carte && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={aActiver} onChange={(e) => setAActiver(e.target.checked)} />
          <span>
            À activer par le lieu (mode B)
            <span className="block text-xs text-ink-2">Refusée aux bornes tant que le personnel du lieu ne l&apos;a pas activée ; sa valeur n&apos;est créditée qu&apos;à l&apos;activation (un stock volé ne vaut rien).</span>
          </span>
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {effet === "DEBITE" && !carte && (
          <label className="block">
            <span className="etiquette">{aActiver ? "Valeur créditée à l'activation (€)" : "Solde de départ (€)"}</span>
            <input className="champ" inputMode="decimal" placeholder="20" value={solde} onChange={(e) => setSolde(e.target.value)} />
          </label>
        )}
        {effet === "DEBITE" && !carte && solde.trim() !== "" && centimes(solde) !== 0 && (
          <div className="sm:col-span-2">
            <ChoixOrigine nom="origine-solde" valeur={origineSolde} onChange={setOrigineSolde} />
          </div>
        )}
        {effet === "OFFERT" && !carte && (
          <label className="block">
            <span className="etiquette">Forfait (tirages au total)</span>
            <input className="champ" type="number" min={1} max={10000} placeholder="Vide : sans limite (personnel)" value={forfait} onChange={(e) => setForfait(e.target.value)} />
            <span className="mt-1 block text-xs text-ink-2">Mode F : décompté à chaque tirage ; épuisé, la borne refuse et l&apos;invité paie par carte bancaire.</span>
          </label>
        )}
        {effet === "OFFERT" && !carte && forfait.trim() !== "" && (
          <div className="space-y-2 sm:col-span-2">
            <ChoixOrigine nom="origine-forfait" valeur={origineSolde} onChange={setOrigineSolde} />
            {origineSolde === "VENDU" && (
              <label className="block w-48">
                <span className="etiquette">Prix du forfait (€) *</span>
                <input className="champ" inputMode="decimal" placeholder="15" value={prixForfait} onChange={(e) => setPrixForfait(e.target.value)} />
              </label>
            )}
          </div>
        )}
        {effet === "DEBITE" ? (
          <label className="block">
            <span className="etiquette">Plafond par nuit (€)</span>
            <input className="champ" inputMode="decimal" placeholder="Aucun" value={plafondEuros} onChange={(e) => setPlafondEuros(e.target.value)} />
          </label>
        ) : (
          <label className="block">
            <span className="etiquette">Plafond par nuit (tirages)</span>
            <input className="champ" type="number" min={1} max={1000} placeholder="Aucun" value={plafondTirages} onChange={(e) => setPlafondTirages(e.target.value)} />
          </label>
        )}
        <label className="block">
          <span className="etiquette">Utilisations par nuit</span>
          <input className="champ" type="number" min={1} max={1000} placeholder="Aucune limite" value={plafondUtilisations} onChange={(e) => setPlafondUtilisations(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Valable jusqu&apos;au</span>
          <input className="champ" type="date" value={expireLe} onChange={(e) => setExpireLe(e.target.value)} />
        </label>
        <ChampValidite duree={duree} unite={unite} onDuree={setDuree} onUnite={setUnite} effet={effet} />
        <ChampZone valeur={zone} onChange={setZone} />
      </div>
      {carte?.validiteDebutLe && <p className="text-xs text-ink-2">Validité commencée le {dateHeure(carte.validiteDebutLe)} : une nouvelle durée compte depuis ce jour-là.</p>}
      <label className="block">
        <span className="etiquette">Notes</span>
        <textarea className="champ" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {carte && <p className="text-xs text-ink-2">Le solde se modifie depuis la fiche de la carte (« Créditer » ou « Retirer »).</p>}
      {erreurSaisie && <p className="text-sm text-bad">{erreurSaisie}</p>}
      {enregistrer.error && <Erreur erreur={enregistrer.error} />}
      <div className="flex flex-wrap items-center gap-2">
        <button className="bouton" disabled={enregistrer.isPending || (!carte && !lieuId)}>{enregistrer.isPending ? "Enregistrement…" : "Enregistrer"}</button>
        {serie.length > 0 && (
          <button type="button" className="bouton-second" onClick={onFermer}>Terminer</button>
        )}
      </div>
      {!carte && (
        <p className="text-xs text-ink-2">
          Après « Enregistrer », la fenêtre reste ouverte pour la carte suivante : l&apos;UID se vide, les autres champs restent. Avec un lecteur USB, passez les cartes l&apos;une après l&apos;autre.
        </p>
      )}
      {serie.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">
            {serie.length} carte{serie.length > 1 ? "s" : ""} enregistrée{serie.length > 1 ? "s" : ""} dans cette série
          </h3>
          <ul className="max-h-40 overflow-y-auto text-sm">
            {serie.map((s) => (
              <li key={s.id} className="flex items-center justify-between border-t border-line py-1">
                <span className="font-mono">{s.uid}</span>
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => onFini(s.id)}>Voir la fiche</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

interface Detail extends Carte {
  /** Jeton du QR code imprimé au dos : mène à la page de la carte, sans lien avec l'UID */
  jeton: string;
  historique: { id: string; le: string; action: string; par: { prenom: string | null; nom: string | null } | null; lieu: string | null; soldeRetireCents: number | null; valeurCents: number | null; numero: string | null; motif: Motif | null }[];
  /** Remplacement : la carte qui remplace celle-ci (et le motif), ou celle qu'elle remplace */
  remplaceePar: { id: number; numero: string } | null;
  motifRemplacement: Motif | null;
  remplace: { id: number; numero: string; motif: Motif | null } | null;
  creePar: { prenom: string | null; nom: string | null } | null;
  activeePar: { prenom: string | null; nom: string | null } | null;
  /** Zone GROUPE : entreprise du lieu d'origine et ses lieux (vide : ce lieu seulement) */
  groupe: { entreprise: string; lieux: string[] } | null;
  /** Messages laissés par l'invité depuis la page de la carte (vide pour un compte client) */
  messages: MessageInvite[];
  /** Recharges en ligne (mode C), vide pour un compte client */
  recharges: { id: number; le: string; prixCents: number; creditCents: number; statut: "EN_ATTENTE" | "PAYEE" | "EXPIREE"; payeeLe: string | null; paiement: string | null; email: string | null }[];
  aujourdhui: { cents: number; tirages: number; utilisations: number };
  utilisations: {
    id: string;
    horodatage: string;
    borne: { id: number; identifiant: string };
    lieu: { id: number; enseigne: string } | null;
    utilisationId: string;
    sessionCode: string | null;
    evenementCode: string | null;
    montantCents: number;
    nb: number;
    accepte: boolean;
    effet: Effet | null;
    montantDebiteCents: number;
    soldeApresCents: number | null;
    raison: string | null;
    annuleeLe: string | null;
    annulationRaison: string | null;
    ventes: { id: string; transactionIdModule: string; statut: string; montantTtcCents: number }[];
  }[];
  mouvements: { id: number; le: string; montantCents: number; soldeApresCents: number; tirages: number | null; tiragesApres: number | null; origine: Origine | "REPORT" | null; note: string | null; par: { prenom: string | null; nom: string | null } | null }[];
}

interface MessageInvite {
  id: number;
  email: string;
  sujet: string | null;
  message: string;
  createdAt: string;
  traiteLe: string | null;
  traitePar: { prenom: string | null; nom: string | null } | null;
  carte?: { id: number; numero: string; lieu: { id: number; enseigne: string } | null };
}

const SUJETS: Record<string, string> = {
  ne_passe_pas: "Carte qui ne passe pas",
  pas_chargee: "Payé mais pas chargée",
  photo: "Photo pas sortie",
  perdue: "Carte perdue",
  facture: "Facture",
  autre: "Autre",
};

/** Un message d'invité, avec « Traité » / « Rouvrir » (droit cartes_lieu.edit) */
function LigneMessage({ m, onCarte }: { m: MessageInvite; onCarte?: (id: number) => void }) {
  const client = useQueryClient();
  const traiter = useMutation({
    mutationFn: (traite: boolean) => api(`/cartes-lieu/messages/${m.id}/traiter`, { method: "POST", json: { traite } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cartes-lieu"] }),
  });
  return (
    <li className="border-t border-line py-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="tabular text-ink-2">{dateHeure(m.createdAt)}</span>
        {m.carte && onCarte && (
          <button type="button" className="font-mono text-accent hover:underline" onClick={() => onCarte(m.carte!.id)}>{m.carte.numero}</button>
        )}
        {m.carte?.lieu && <span className="text-ink-2">{m.carte.lieu.enseigne}</span>}
        {m.sujet && <Badge ton="neutre">{SUJETS[m.sujet] ?? m.sujet}</Badge>}
        <a className="text-accent hover:underline" href={`mailto:${m.email}`}>{m.email}</a>
        <Gate perm="cartes_lieu.edit">
          <button type="button" className="ml-auto text-xs text-accent hover:underline" disabled={traiter.isPending} onClick={() => traiter.mutate(!m.traiteLe)}>
            {m.traiteLe ? "Rouvrir" : "Marquer traité"}
          </button>
        </Gate>
      </div>
      <p className="mt-1 whitespace-pre-line">{m.message}</p>
      {m.traiteLe && <p className="text-xs text-ink-2">Traité le {dateHeure(m.traiteLe)}{m.traitePar && ` par ${nomDe(m.traitePar)}`}</p>}
    </li>
  );
}

/** Messages des invités pas encore traités (page Assistance de la carte), en tête de la page Cartes du lieu */
function MessagesInvites({ onCarte }: { onCarte: (id: number) => void }) {
  const { data } = useQuery({ queryKey: ["cartes-lieu", "messages"], queryFn: () => api<MessageInvite[]>("/cartes-lieu/messages") });
  if (!data?.length) return null;
  return (
    <div className="carte mb-4 p-4 text-sm">
      <h2 className="font-medium">Messages des invités à traiter ({data.length})</h2>
      <p className="mb-1 text-xs text-ink-2">Envoyés depuis la page de la carte (QR code). Répondez par e-mail, puis marquez le message traité.</p>
      <ul>{data.map((m) => <LigneMessage key={m.id} m={m} onCarte={onCarte} />)}</ul>
    </div>
  );
}

const nomDe = (p: { prenom: string | null; nom: string | null } | null) => (p ? [p.prenom, p.nom].filter(Boolean).join(" ") : "");

/** Gestes tracés sur une carte (entrée, lieu, stock, désactivation) */
const geste = (g: Detail["historique"][number]) =>
  ({
    ENTREE: g.lieu ? `Entrée, confiée au lieu « ${g.lieu} »` : "Entrée en stock",
    LIEU: `Confiée au lieu « ${g.lieu ?? "?"} »`,
    STOCK: `Remise en stock${g.lieu ? ` (quitte « ${g.lieu} »)` : ""}${g.soldeRetireCents ? `, solde de ${euros(g.soldeRetireCents)} remis à zéro` : ""}`,
    DESACTIVATION: "Désactivée",
    REACTIVATION: "Réactivée",
    ACTIVATION: `Activée${g.valeurCents ? `, ${euros(g.valeurCents)} crédités` : ""}`,
    REMPLACEE: `Remplacée par ${g.numero ?? "?"}${g.motif ? ` (carte ${MOTIFS[g.motif]})` : ""}`,
    REMPLACE: `Remplace ${g.numero ?? "?"}${g.motif ? ` (carte ${MOTIFS[g.motif]})` : ""}${g.lieu ? `, au lieu « ${g.lieu} »` : ""}`,
  })[g.action] ?? g.action;

/**
 * Remplacer une carte perdue, volée ou abîmée : l'ancienne est désactivée, son solde (part payée et part offerte) et ses
 * réglages passent à la nouvelle, avec la même fin de validité. Le crédit reporté (« Report ») n'entre pas dans le CA.
 */
function RemplacerCarte({ carte, onFermer, onRemplacee }: { carte: Detail; onFermer: () => void; onRemplacee: (id: number) => void }) {
  const client = useQueryClient();
  const [motif, setMotif] = useState<Motif>("PERDUE");
  const [source, setSource] = useState<"stock" | "borne">("stock");
  const [numero, setNumero] = useState("");
  const [uid, setUid] = useState("");
  const inconnues = useQuery({
    queryKey: ["cartes-lieu", "inconnues", carte.lieu?.id],
    queryFn: () => api<{ uid: string; derniere: string; borne: { identifiant: string }; lieu: { enseigne: string } | null }[]>(`/cartes-lieu/inconnues${qs({ lieuId: carte.lieu?.id })}`),
    enabled: source === "borne",
  });
  const envoyer = useMutation({
    mutationFn: () =>
      api<{ id: number; numero: string; soldeCents: number }>(`/cartes-lieu/${carte.id}/remplacer`, {
        method: "POST",
        json: source === "stock" ? { motif, numero: numero.trim() } : { motif, uid },
      }),
    onSuccess: (r) => {
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      onFermer();
      onRemplacee(r.id);
    },
  });
  const pret = source === "stock" ? !!numero.trim() : !!uid;
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (pret) envoyer.mutate();
      }}
    >
      <p>
        La carte {carte.numero} sera désactivée tout de suite.
        {carte.effet === "DEBITE" && carte.soldeCents > 0 && <> Son solde de {euros(carte.soldeCents)}{carte.soldeOffertCents > 0 && <> (dont {euros(carte.soldeOffertCents)} offerts)</>} passe à la nouvelle carte, hors CA.</>}
        {carte.effet === "OFFERT" && !!carte.tiragesRestants && <> Ses {tirages(carte.tiragesRestants)} restants passent à la nouvelle carte.</>}
        {" "}Lieu, zone, plafonds et fin de validité sont repris.
      </p>
      <fieldset>
        <legend className="etiquette">Motif *</legend>
        <div className="flex flex-wrap gap-x-4">
          {(Object.keys(MOTIFS) as Motif[]).map((m) => (
            <label key={m} className="flex items-center gap-1.5">
              <input type="radio" name="motif" checked={motif === m} onChange={() => setMotif(m)} /> Carte {MOTIFS[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="etiquette">Nouvelle carte *</legend>
        <div className="flex flex-wrap gap-x-4">
          <label className="flex items-center gap-1.5"><input type="radio" name="source" checked={source === "stock"} onChange={() => setSource("stock")} /> Une carte en stock</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="source" checked={source === "borne"} onChange={() => setSource("borne")} /> Une carte passée à une borne</label>
        </div>
      </fieldset>
      {source === "stock" ? (
        <label className="block">
          <span className="etiquette">Numéro imprimé</span>
          <input className="champ font-mono" placeholder="SZ-004188" value={numero} onChange={(e) => setNumero(e.target.value)} />
        </label>
      ) : inconnues.error ? (
        <Erreur erreur={inconnues.error} />
      ) : !inconnues.data ? (
        <Chargement />
      ) : inconnues.data.length ? (
        <label className="block">
          <span className="etiquette">Carte présentée, pas encore enregistrée</span>
          <select className="champ" value={uid} onChange={(e) => setUid(e.target.value)}>
            <option value="">Choisir…</option>
            {inconnues.data.map((i) => (
              <option key={i.uid} value={i.uid}>{i.uid} · {i.borne.identifiant}{i.lieu ? ` · ${i.lieu.enseigne}` : ""} · {dateHeure(i.derniere)}</option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-ink-2">Aucune carte présentée récemment aux bornes de ce lieu. Passez la nouvelle carte sur une borne, puis rouvrez ce choix.</p>
      )}
      <div className="flex gap-2">
        <button className="bouton" disabled={!pret || envoyer.isPending}>{envoyer.isPending ? "Remplacement…" : "Remplacer"}</button>
        <button type="button" className="bouton-second" onClick={onFermer}>Annuler</button>
      </div>
      {envoyer.error && <Erreur erreur={envoyer.error} />}
    </form>
  );
}

function DetailCarte({ id, onModifier, onCarte }: { id: number; onModifier: (c: Carte) => void; onCarte: (id: number) => void }) {
  const client = useQueryClient();
  // Compte client : consulter et désactiver seulement (crédits, modification et stock réservés à Selfizee)
  const compteClient = estCompteClient();
  const { data: c, error } = useQuery({ queryKey: ["cartes-lieu", "detail", id], queryFn: () => api<Detail>(`/cartes-lieu/${id}`) });
  const a = useDroits();
  const activer = useMutation({
    mutationFn: () => api(`/cartes-lieu/${id}/activer`, { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cartes-lieu"] }),
  });
  const basculer = useMutation({
    mutationFn: (actif: boolean) => api(`/cartes-lieu/${id}/desactiver`, { method: "POST", json: { actif } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cartes-lieu"] }),
  });
  const [versStock, setVersStock] = useState(false);
  const [remplacer, setRemplacer] = useState(false);
  const [remettreAZero, setRemettreAZero] = useState(false);
  const stocker = useMutation({
    mutationFn: () => api(`/cartes-lieu/${id}/stock`, { method: "POST", json: { remettreAZero } }),
    onSuccess: () => {
      setVersStock(false);
      setRemettreAZero(false);
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
    },
  });
  if (error) return <Erreur erreur={error} />;
  if (!c) return <Chargement />;
  const p = plafond(c);
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-xl font-semibold">{c.numero}</span>
        {c.libelle && <span className="text-xl">{c.libelle}</span>}
        <Badge ton={ETATS[c.etat].ton}>{ETATS[c.etat].libelle}</Badge>
        {c.effet === "OFFERT" && c.tiragesRestants != null && (
          <span className="ml-auto text-right">
            <span className="block text-2xl font-semibold tabular">{tirages(c.tiragesRestants)}</span>
            <span className="block text-xs text-ink-2">restants sur le forfait</span>
          </span>
        )}
        {c.effet === "DEBITE" && (
          <span className="ml-auto text-right">
            <span className="block text-2xl font-semibold tabular">{euros(c.soldeCents)}</span>
            {c.soldeOffertCents > 0 && <span className="block text-xs text-ink-2">dont {euros(c.soldeOffertCents)} offerts (hors commission)</span>}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {c.uid && (<><dt className="text-ink-2">UID</dt><dd className="font-mono">{c.uid} <span className="font-sans text-xs text-ink-2">· jamais montré à un invité ni au lieu</span></dd></>)}
        <dt className="text-ink-2">QR code</dt>
        <dd>
          <span className="font-mono">{c.jeton}</span>{" "}
          <a className="text-xs text-accent hover:underline" href={`/c/${c.jeton}`} target="_blank" rel="noreferrer">Page de l&apos;invité ↗</a>
        </dd>
        {c.lot && (<><dt className="text-ink-2">Lot</dt><dd>{c.lot.nom}</dd></>)}
        <dt className="text-ink-2">Effet</dt><dd>{EFFETS[c.effet]}</dd>
        <dt className="text-ink-2">Lieu</dt>
        <dd>{c.lieu ? <><Link className="hover:underline" href={`/lieux/${c.lieu.id}`}>{c.lieu.enseigne}</Link> · lieu d&apos;origine</> : "En stock : refusée par toutes les bornes"}</dd>
        <dt className="text-ink-2">Valable</dt>
        <dd>
          {ZONES[c.zone]}
          {c.zone === "GROUPE" && (
            <span className="block text-xs text-ink-2">
              {c.groupe ? `${c.groupe.entreprise} : ${c.groupe.lieux.join(", ")}` : "Le lieu n'appartient à aucune entreprise : la carte ne marche que dans ce lieu."}
            </span>
          )}
        </dd>
        <dt className="text-ink-2">Plafond</dt>
        <dd className="tabular">
          {p ?? "aucun"}
          <span className="text-ink-2">
            {" · cette nuit : "}
            {c.effet === "DEBITE" ? euros(c.aujourdhui.cents) : `${c.aujourdhui.tirages} tirage${c.aujourdhui.tirages > 1 ? "s" : ""}`}
            {` en ${c.aujourdhui.utilisations} utilisation${c.aujourdhui.utilisations > 1 ? "s" : ""}`}
          </span>
        </dd>
        <dt className="text-ink-2">Valable jusqu&apos;au</dt>
        <dd>
          {c.finValidite ? `${jour(c.finValidite)} (nuit comprise, jusqu'à 12 h le lendemain)` : c.validite ? "pas encore commencée" : "sans limite"}
          {(c.expireLe || c.validite) && (
            <span className="block text-xs text-ink-2">
              {[
                c.expireLe ? `date fixe : ${jour(c.expireLe)}` : null,
                c.validite ? `durée : ${texteDuree(c.validite)}${c.validiteDebutLe ? `, depuis le ${dateHeure(c.validiteDebutLe)}` : c.effet === "OFFERT" ? ", à partir de l'arrivée au lieu" : ", à partir du premier crédit au lieu"}` : null,
              ].filter(Boolean).join(" · ")}
            </span>
          )}
        </dd>
        {c.activationRequise && (
          <>
            <dt className="text-ink-2">Activation</dt>
            <dd>
              {c.activeeLe
                ? <>Activée le {dateHeure(c.activeeLe)}{c.activeePar && ` par ${nomDe(c.activeePar)}`}</>
                : <>À activer par le lieu : refusée aux bornes d&apos;ici là</>}
              {c.effet === "DEBITE" && (
                <span className="block text-xs text-ink-2">
                  Valeur {c.activeeLe ? "créditée" : "prévue"} : {euros(c.valeurActivationCents)}{c.origineActivation ? ` (${ORIGINES[c.origineActivation].toLowerCase()})` : ""}
                </span>
              )}
            </dd>
          </>
        )}
        {c.remplaceePar && (
          <>
            <dt className="text-ink-2">Remplacée par</dt>
            <dd>
              <button type="button" className="font-mono text-accent hover:underline" onClick={() => onCarte(c.remplaceePar!.id)}>{c.remplaceePar.numero}</button>
              {c.motifRemplacement && ` · carte ${MOTIFS[c.motifRemplacement]}`}
            </dd>
          </>
        )}
        {c.remplace && (
          <>
            <dt className="text-ink-2">Remplace</dt>
            <dd>
              <button type="button" className="font-mono text-accent hover:underline" onClick={() => onCarte(c.remplace!.id)}>{c.remplace.numero}</button>
              {c.remplace.motif && ` · carte ${MOTIFS[c.remplace.motif]}`}
            </dd>
          </>
        )}
        <dt className="text-ink-2">Enregistrée</dt><dd>le {dateHeure(c.creeLe)}{c.creePar && ` par ${nomDe(c.creePar)}`}</dd>
        {c.notes && (<><dt className="text-ink-2">Notes</dt><dd className="whitespace-pre-line">{c.notes}</dd></>)}
      </dl>

      {c.etat === "a_activer" && (a("cartes_lieu.activer") || a("cartes_lieu.edit")) && (
        <div>
          <button
            type="button"
            className="bouton"
            disabled={activer.isPending}
            onClick={() => confirm(`Activer la carte ${c.numero} ?${c.effet === "DEBITE" && c.valeurActivationCents ? ` ${euros(c.valeurActivationCents)} seront crédités.` : ""}`) && activer.mutate()}
          >
            Activer la carte
          </button>
          {activer.error && <Erreur erreur={activer.error} />}
        </div>
      )}

      <Gate perm="cartes_lieu.edit">
        <div className="flex flex-wrap gap-2">
          {!compteClient && <button type="button" className="bouton-second" onClick={() => onModifier(c)}>Modifier</button>}
          {c.desactiveLe ? (
            <button type="button" className="bouton-second" disabled={basculer.isPending} onClick={() => basculer.mutate(true)}>Réactiver la carte</button>
          ) : (
            <button
              type="button"
              className="bouton-second text-bad"
              disabled={basculer.isPending}
              onClick={() => confirm("Désactiver cette carte ? Les bornes la refuseront (carte perdue, volée ou copiée).") && basculer.mutate(false)}
            >
              Désactiver la carte
            </button>
          )}
          {c.lieu && !versStock && !compteClient && (
            <button type="button" className="bouton-second" onClick={() => setVersStock(true)}>Remettre en stock</button>
          )}
          {c.lieu && !c.remplaceePar && !compteClient && !remplacer && (
            <button type="button" className="bouton-second" onClick={() => setRemplacer(true)}>Remplacer la carte</button>
          )}
        </div>
        {remplacer && <RemplacerCarte carte={c} onFermer={() => setRemplacer(false)} onRemplacee={onCarte} />}
        {basculer.error && <Erreur erreur={basculer.error} />}
        {versStock && c.lieu && (
          <div className="rounded-md border border-line p-3">
            <p className="mb-2">La carte quitte « {c.lieu.enseigne} » et sera refusée par toutes les bornes jusqu&apos;à ce qu&apos;elle soit confiée à un lieu.</p>
            {c.effet === "DEBITE" && c.soldeCents > 0 && (
              <label className="mb-2 flex items-center gap-2">
                <input type="checkbox" checked={remettreAZero} onChange={(e) => setRemettreAZero(e.target.checked)} />
                Remettre le solde de {euros(c.soldeCents)} à zéro (retrait tracé) ; sinon il est gardé
              </label>
            )}
            <div className="flex gap-2">
              <button type="button" className="bouton" disabled={stocker.isPending} onClick={() => stocker.mutate()}>Remettre en stock</button>
              <button type="button" className="bouton-second" onClick={() => setVersStock(false)}>Annuler</button>
            </div>
            {stocker.error && <Erreur erreur={stocker.error} />}
          </div>
        )}
        {c.effet === "DEBITE" && !compteClient && <Mouvement id={id} />}
        {c.effet === "OFFERT" && !compteClient && <MouvementTirages id={id} forfait={c.tiragesRestants} />}
      </Gate>

      {c.messages.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">Messages de l&apos;invité ({c.messages.length})</h3>
          <ul>{c.messages.map((m) => <LigneMessage key={m.id} m={m} />)}</ul>
        </div>
      )}

      {c.recharges.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">Recharges en ligne ({c.recharges.length})</h3>
          <ul>
            {c.recharges.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 border-t border-line py-1.5">
                <span className="tabular text-ink-2">{dateHeure(r.le)}</span>
                <span className="tabular">{euros(r.prixCents)} payés{r.creditCents > r.prixCents ? `, ${euros(r.creditCents)} crédités` : ""}</span>
                <Badge ton={r.statut === "PAYEE" ? "ok" : r.statut === "EXPIREE" ? "neutre" : "warn"}>{{ PAYEE: "Payée", EN_ATTENTE: "En attente", EXPIREE: "Abandonnée" }[r.statut]}</Badge>
                {r.paiement && <span className="font-mono text-xs text-ink-2">{r.paiement}</span>}
                {r.email && <span className="text-xs text-ink-2">{r.email}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {c.historique.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">Historique de la carte</h3>
          <ul>
            {c.historique.map((g) => (
              <li key={g.id} className="flex flex-wrap gap-x-3 border-t border-line py-1.5">
                <span className="tabular text-ink-2">{dateHeure(g.le)}</span>
                <span>{geste(g)}</span>
                {g.par && <span className="text-xs text-ink-2">{nomDe(g.par)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="mb-1 text-xs font-medium text-ink-2">Utilisations ({c.utilisations.length})</h3>
        {c.utilisations.length ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="text-left text-xs text-ink-2">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Date</th>
                  <th className="py-1.5 pr-3 font-medium">Borne · lieu</th>
                  <th className="py-1.5 pr-3 font-medium">Commande</th>
                  <th className="py-1.5 pr-3 font-medium">Résultat</th>
                  <th className="py-1.5 font-medium">Vente</th>
                </tr>
              </thead>
              <tbody className="tabular">
                {c.utilisations.map((u) => (
                  <tr key={u.id} className="border-t border-line align-top">
                    <td className="py-1.5 pr-3">{dateHeure(u.horodatage)}</td>
                    <td className="py-1.5 pr-3">
                      {u.borne.identifiant}{u.lieu ? ` · ${u.lieu.enseigne}` : ""}
                      {u.evenementCode && <span className="block text-xs text-ink-2">Événement {u.evenementCode}</span>}
                    </td>
                    <td className="py-1.5 pr-3">{euros(u.montantCents)} · {u.nb} tirage{u.nb > 1 ? "s" : ""}</td>
                    <td className="py-1.5 pr-3">
                      {u.accepte ? (
                        u.effet === "DEBITE" ? <>Débitée {euros(u.montantDebiteCents)}{u.soldeApresCents != null && <span className="text-xs text-ink-2"> · reste {euros(u.soldeApresCents)}</span>}</> : "Tirages offerts"
                      ) : (
                        <span className="text-warn-ink">Refusée : {RAISONS[u.raison ?? ""] ?? u.raison}</span>
                      )}
                      {u.accepte && u.annuleeLe && (
                        <span className="block text-xs text-ink-2">
                          Annulée le {dateHeure(u.annuleeLe)}{u.annulationRaison ? ` (${ANNULATIONS[u.annulationRaison] ?? u.annulationRaison})` : ""}{u.effet === "DEBITE" ? ", montant rendu" : ""}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 text-xs">
                      {u.ventes.length
                        ? u.ventes.map((v) => (
                            <Link key={v.id} className="block text-accent hover:underline" href={`/paiements?q=${encodeURIComponent(v.transactionIdModule)}`}>
                              {euros(v.montantTtcCents)} · {STATUTS_PAIEMENT[v.statut]?.libelle ?? v.statut}
                            </Link>
                          ))
                        : <span className="font-mono text-ink-muted">{u.utilisationId}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-ink-muted">Pas encore présentée à une borne.</p>
        )}
      </div>

      {c.effet === "OFFERT" && c.mouvements.some((m) => m.tirages != null) && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">Forfait : ajouts et retraits de tirages</h3>
          <table className="w-full">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Date</th>
                <th className="py-1.5 pr-3 text-right font-medium">Tirages</th>
                <th className="py-1.5 pr-3 text-right font-medium">Restants après</th>
                <th className="py-1.5 pr-3 text-right font-medium">Prix</th>
                <th className="py-1.5 pr-3 font-medium">Origine</th>
                <th className="py-1.5 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {c.mouvements.filter((m) => m.tirages != null).map((m) => (
                <tr key={m.id} className="border-t border-line">
                  <td className="py-1.5 pr-3">{dateHeure(m.le)}{m.par && <span className="block text-xs text-ink-2">{nomDe(m.par)}</span>}</td>
                  <td className={`py-1.5 pr-3 text-right ${m.tirages! < 0 ? "text-bad" : ""}`}>{m.tirages! > 0 ? "+" : ""}{nombre(m.tirages!)}</td>
                  <td className="py-1.5 pr-3 text-right">{m.tiragesApres != null ? nombre(m.tiragesApres) : "—"}</td>
                  <td className="py-1.5 pr-3 text-right">{m.montantCents ? euros(m.montantCents) : "—"}</td>
                  <td className="py-1.5 pr-3">{m.origine ? ORIGINES[m.origine] : <span className="text-ink-muted">—</span>}</td>
                  <td className="py-1.5 text-ink-2">{m.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {c.effet === "DEBITE" && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-ink-2">Crédits et retraits ({c.mouvements.length})</h3>
          {c.mouvements.length ? (
            <table className="w-full">
              <thead className="text-left text-xs text-ink-2">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Date</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Montant</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Solde après</th>
                  <th className="py-1.5 pr-3 font-medium">Origine</th>
                  <th className="py-1.5 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="tabular">
                {c.mouvements.map((m) => (
                  <tr key={m.id} className="border-t border-line">
                    <td className="py-1.5 pr-3">{dateHeure(m.le)}{m.par && <span className="block text-xs text-ink-2">{nomDe(m.par)}</span>}</td>
                    <td className={`py-1.5 pr-3 text-right ${m.montantCents < 0 ? "text-bad" : ""}`}>{m.montantCents > 0 ? "+" : ""}{euros(m.montantCents)}</td>
                    <td className="py-1.5 pr-3 text-right">{euros(m.soldeApresCents)}</td>
                    <td className="py-1.5 pr-3">{m.origine ? ORIGINES[m.origine] : <span className="text-ink-muted">—</span>}</td>
                    <td className="py-1.5 text-ink-2">{m.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-ink-muted">Aucun crédit ni retrait.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Créditer (rechargement payé au lieu, geste commercial) ou retirer du crédit, avec une note */
function Mouvement({ id }: { id: number }) {
  const client = useQueryClient();
  const [montant, setMontant] = useState("");
  const [note, setNote] = useState("");
  const [origine, setOrigine] = useState<Origine | "">("");
  const [erreurSaisie, setErreurSaisie] = useState<string | null>(null);
  const envoyer = useMutation({
    mutationFn: (montantCents: number) =>
      api(`/cartes-lieu/${id}/mouvement`, { method: "POST", json: { montantCents, origine: montantCents > 0 ? origine : null, note: note.trim() || null } }),
    onSuccess: () => {
      setMontant("");
      setNote("");
      setOrigine("");
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
    },
  });
  const soumettre = (signe: 1 | -1) => {
    const c = centimes(montant);
    if (!c || c <= 0) return setErreurSaisie("Saisissez un montant positif, par exemple 20 ou 6,50.");
    if (signe > 0 && !origine) return setErreurSaisie("Indiquez l'origine du crédit : vendu, offert ou test.");
    setErreurSaisie(null);
    envoyer.mutate(signe * c);
  };
  return (
    <div className="mt-3 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-32">
          <span className="etiquette">Montant (€)</span>
          <input className="champ" inputMode="decimal" placeholder="20" value={montant} onChange={(e) => setMontant(e.target.value)} />
        </label>
        <label className="block min-w-48 flex-1">
          <span className="etiquette">Note</span>
          <input className="champ" maxLength={500} placeholder="Rechargement payé au bar, geste commercial…" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="button" className="bouton" disabled={envoyer.isPending} onClick={() => soumettre(1)}>Créditer</button>
        <button type="button" className="bouton-second" disabled={envoyer.isPending} onClick={() => soumettre(-1)}>Retirer</button>
      </div>
      <div className="mt-2">
        <ChoixOrigine nom={`origine-credit-${id}`} valeur={origine} onChange={setOrigine} />
        <p className="text-xs text-ink-2">L&apos;origine sert seulement pour « Créditer ».</p>
      </div>
      {erreurSaisie && <p className="mt-2 text-sm text-bad">{erreurSaisie}</p>}
      {envoyer.error && <Erreur erreur={envoyer.error} />}
    </div>
  );
}

/**
 * Forfait de tirages (mode F) : ajouter des tirages (forfait vendu au lieu, geste) ou en retirer. Sur une carte de
 * tirages offerts sans forfait (personnel), un ajout lui en crée un : elle sera alors limitée à ces tirages.
 */
function MouvementTirages({ id, forfait }: { id: number; forfait: number | null }) {
  const client = useQueryClient();
  const [nb, setNb] = useState("");
  const [prix, setPrix] = useState("");
  const [note, setNote] = useState("");
  const [origine, setOrigine] = useState<Origine | "">("");
  const [erreurSaisie, setErreurSaisie] = useState<string | null>(null);
  const envoyer = useMutation({
    mutationFn: (corps: Record<string, unknown>) => api(`/cartes-lieu/${id}/tirages`, { method: "POST", json: corps }),
    onSuccess: () => {
      setNb("");
      setPrix("");
      setNote("");
      setOrigine("");
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
    },
  });
  const soumettre = (signe: 1 | -1) => {
    const n = Number(nb);
    if (!Number.isInteger(n) || n < 1) return setErreurSaisie("Saisissez un nombre de tirages, 1 ou plus.");
    if (signe > 0 && !origine) return setErreurSaisie("Indiquez l'origine des tirages : vendu, offert ou test.");
    const prixCents = signe > 0 && origine === "VENDU" ? centimes(prix) : null;
    if (signe > 0 && origine === "VENDU" && prixCents == null) return setErreurSaisie("Indiquez le prix payé pour ces tirages (il entre dans le CA).");
    if (signe < 0 && forfait == null) return setErreurSaisie("Cette carte n'a pas de forfait.");
    if (signe > 0 && forfait == null && !confirm("Cette carte n'a pas de forfait : elle sera limitée aux tirages ajoutés. Continuer ?")) return;
    setErreurSaisie(null);
    envoyer.mutate({ tirages: signe * n, origine: signe > 0 ? origine : null, prixCents, note: note.trim() || null });
  };
  return (
    <div className="mt-3 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-28">
          <span className="etiquette">Tirages</span>
          <input className="champ" type="number" min={1} max={10000} placeholder="5" value={nb} onChange={(e) => setNb(e.target.value)} />
        </label>
        {origine === "VENDU" && (
          <label className="block w-28">
            <span className="etiquette">Prix (€)</span>
            <input className="champ" inputMode="decimal" placeholder="15" value={prix} onChange={(e) => setPrix(e.target.value)} />
          </label>
        )}
        <label className="block min-w-48 flex-1">
          <span className="etiquette">Note</span>
          <input className="champ" maxLength={500} placeholder="Formule anniversaire, geste commercial…" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="button" className="bouton" disabled={envoyer.isPending} onClick={() => soumettre(1)}>Ajouter des tirages</button>
        {forfait != null && <button type="button" className="bouton-second" disabled={envoyer.isPending} onClick={() => soumettre(-1)}>Retirer</button>}
      </div>
      <div className="mt-2">
        <ChoixOrigine nom={`origine-tirages-${id}`} valeur={origine} onChange={setOrigine} />
        <p className="text-xs text-ink-2">L&apos;origine sert seulement pour « Ajouter des tirages ». Un forfait vendu entre dans le CA par son prix.</p>
      </div>
      {erreurSaisie && <p className="mt-2 text-sm text-bad">{erreurSaisie}</p>}
      {envoyer.error && <Erreur erreur={envoyer.error} />}
    </div>
  );
}

/** Activer d'un coup les cartes à activer d'un lot ou d'une plage, déjà associées au lieu (mode B, § 4) */
function ActiverLot({ lieuId, lots }: { lieuId: number; lots: Lot[] }) {
  const client = useQueryClient();
  const [lotId, setLotId] = useState("");
  const [de, setDe] = useState("");
  const [aNum, setANum] = useState("");
  const envoyer = useMutation({
    mutationFn: () =>
      api<{ trouvees: number; activees: number; deja: number; sansActivation: number; desactivees: number; horsLieu: number }>("/cartes-lieu/activer", {
        method: "POST",
        json: lotId ? { lieuId, lotId: Number(lotId) } : { lieuId, de, a: aNum || de },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cartes-lieu"] }),
  });
  const r = envoyer.data;
  const aActiver = lots.filter((l) => l.activationRequise);
  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        envoyer.mutate();
      }}
    >
      <label className="block">
        <span className="etiquette">Lot</span>
        <select className="champ" value={lotId} onChange={(e) => setLotId(e.target.value)}>
          <option value="">Une plage de numéros</option>
          {aActiver.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
        </select>
      </label>
      {!lotId && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="etiquette">Du numéro *</span>
            <input className="champ font-mono" required placeholder="SZ-004100" value={de} onChange={(e) => setDe(e.target.value)} />
          </label>
          <label className="block">
            <span className="etiquette">Au numéro</span>
            <input className="champ font-mono" placeholder="SZ-004149" value={aNum} onChange={(e) => setANum(e.target.value)} />
          </label>
        </div>
      )}
      <button className="bouton" disabled={envoyer.isPending}>{envoyer.isPending ? "Activation…" : "Activer"}</button>
      {envoyer.error && <Erreur erreur={envoyer.error} />}
      {r && (
        <p>
          <strong>{nombre(r.activees)} carte{r.activees > 1 ? "s" : ""} activée{r.activees > 1 ? "s" : ""}</strong> sur {nombre(r.trouvees)} trouvée{r.trouvees > 1 ? "s" : ""}
          {[
            r.deja ? `${nombre(r.deja)} déjà activée${r.deja > 1 ? "s" : ""}` : null,
            r.sansActivation ? `${nombre(r.sansActivation)} sans activation` : null,
            r.desactivees ? `${nombre(r.desactivees)} désactivée${r.desactivees > 1 ? "s" : ""}` : null,
            r.horsLieu ? `${nombre(r.horsLieu)} pas à ce lieu (ignorée${r.horsLieu > 1 ? "s" : ""})` : null,
          ].filter(Boolean).map((t) => ` · ${t}`).join("")}
          .
        </p>
      )}
    </form>
  );
}
