"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { api, fichierProtege, libelleTypeMedia, qs, telecharger, type MediaDetail, type MediaResume, type PageMedias, type ResumeMedias } from "@/lib/api";
import { Badge, Chargement, Erreur, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { FlecheModale, useGlissement } from "@/components/NavigationModale";
import { usePerm } from "@/lib/perms";
import { dateHeure, euros, GRATUITES, libelleMoyen, nombre } from "@/lib/format";
import { GalerieBooth, libelleCreneauBooth } from "@/components/GalerieBooth";
import { GalerieClient } from "@/components/GalerieClient";

// Galerie des médias reçus de PikCloud pour un lieu (onglet Galerie de la fiche lieu) : les photos et vidéos
// des séances, par événement. Les vignettes arrivent avec la liste ; le fichier en taille réelle est lu avec
// le jeton à l'ouverture (fichierProtege), jamais par un lien direct. Comme sur BoothPay (retour du 12/11) : les
// séances payées sont marquées et filtrables, et on passe d'un média à l'autre avec les flèches du clavier.

export const PAR_PAGE = 48;

const STATUTS: Record<MediaResume["statut"], string> = {
  ABSENT: "Pas encore annoncé",
  A_TELECHARGER: "En attente de téléchargement",
  TELECHARGE: "Reçu",
  ERREUR: "Téléchargement en erreur",
  PURGE: "Fichier supprimé",
};

/** Pourquoi le fichier n'est plus là, en clair (retour du 13/11 : « Fichier purgé » ne disait rien). */
function suppression(m: Pick<MediaResume, "purgeMotif" | "purgeLe">): { court: string; long: string } {
  const le = m.purgeLe ? ` le ${dateHeure(m.purgeLe)}` : "";
  if (m.purgeMotif === "RGPD") {
    return { court: "Supprimé à la demande de l'invité", long: `Photo supprimée${le} à la demande de l'invité, depuis la plateforme RGPD ou le lien « Supprimer mes photos ». Le fichier est effacé définitivement.` };
  }
  if (m.purgeMotif === "CONSERVATION") {
    return { court: "Supprimé (durée de conservation)", long: `Photo supprimée automatiquement${le} : la durée de conservation des médias est dépassée. Le fichier est effacé définitivement.` };
  }
  return { court: "Fichier supprimé", long: "Fichier supprimé : durée de conservation dépassée, ou demande de l'invité (RGPD). Il est effacé définitivement." };
}

const STATUTS_VENTE: Record<string, string> = {
  ACCEPTEE: "acceptée",
  REFUSEE: "refusée",
  ANNULEE: "annulée",
  REMBOURSEE: "remboursée",
  EXPIREE: "sans réponse du terminal",
  OFFERTE: "offerte",
};

/**
 * Photo validée sans paiement (mode gratuit, code staff, sans tirage…) : pas une vente. Retour du 04/12 : « 0,00 € ·
 * acceptée » laissait croire à un achat. Même règle que « Sans action » de la liste des ventes (routes/ventes.ts).
 */
const sansAchat = (v: NonNullable<MediaDetail["vente"]>) => v.statut === "ACCEPTEE" && (v.moyenPaiement === "AUCUN" || v.montantTtcCents === 0);

const libelleEvenement = (e: { code: string; nom: string | null; habituel: boolean }) => (e.habituel ? `Événement habituel · ${e.code}` : `${e.nom ?? "Événement"} · ${e.code}`);

/** Paramètre « evenement » de l'adresse, posé par le lien « Galerie » de la fiche événement. */
const evenementDemande = () => (typeof window === "undefined" ? "" : new URL(window.location.href).searchParams.get("evenement") ?? "");

/**
 * Galerie d'un lieu (sélecteur d'événement) ou, avec `evenementId`, d'un seul événement depuis sa fiche :
 * le filtre est alors fixe et le sélecteur caché.
 */
export function GalerieMedias({ lieuId, evenementId }: { lieuId: number; evenementId?: number }) {
  const relance = usePerm("medias.manage");
  const client = useQueryClient();
  const [evenement, setEvenement] = useState(() => (evenementId ? String(evenementId) : evenementDemande()));
  const [type, setType] = useState("");
  const [du, setDu] = useState("");
  const [au, setAu] = useState("");
  const [tests, setTests] = useState(false);
  const [vente, setVente] = useState("");
  const [impression, setImpression] = useState("");
  const [page, setPage] = useState(1);

  const resume = useQuery({ queryKey: ["medias-resume", lieuId], queryFn: () => api<ResumeMedias>(`/lieux/${lieuId}/medias/resume`) });
  // Créneau booth choisi (« booth:<id> ») : ses photos sont lues chez Booth, pas dans la table des médias
  const estBooth = evenement.startsWith("booth:");
  const creneauBooth = estBooth ? (resume.data?.booth?.find((b) => `booth:${b.id}` === evenement) ?? null) : null;
  const filtres = { evenement, type, du, au, tests: tests ? "1" : "", vente, impression, page, parPage: PAR_PAGE };
  const liste = useQuery({
    queryKey: ["medias", lieuId, filtres],
    queryFn: () => api<PageMedias>(`/lieux/${lieuId}/medias${qs(filtres)}`),
    placeholderData: keepPreviousData,
    enabled: !estBooth,
  });

  const changer = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  // Relance de tous les téléchargements en attente ou en erreur du lieu (admin) ; le worker repasse aussitôt
  const relancer = useMutation({
    mutationFn: () => api<{ relances: number }>(`/lieux/${lieuId}/medias/relancer`, { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["medias"] }).then(() => client.invalidateQueries({ queryKey: ["medias-resume", lieuId] })),
  });

  const r = resume.data;
  const aRelancer = r ? r.enAttente + r.enErreur : 0;
  // Depuis la fiche événement : le compte de cet événement seulement (les types et la dernière séance sont ceux du lieu)
  const total = r ? (evenementId ? (r.parEvenement.find((e) => e.id === evenementId)?.total ?? 0) : r.total) : 0;

  return (
    <div className="space-y-4">
      {r && !estBooth && (
        <p className="text-sm text-ink-2">
          <span className="font-semibold tabular text-ink">{nombre(total)}</span> {total > 1 ? "médias reçus" : "média reçu"}
          {evenementId && " pour cet événement"}
          {!evenementId && r.derniere && <> · dernière séance le {dateHeure(r.derniere)}</>}
          {!evenementId && r.parType.length > 0 && <> · {r.parType.map((t) => `${nombre(t.total)} ${libelleTypeMedia(t.type).toLowerCase()}`).join(", ")}</>}
        </p>
      )}
      {r && aRelancer > 0 && (
        <p className="flex flex-wrap items-center gap-3 rounded-md bg-surface-2 px-3 py-2 text-sm">
          <span>
            {r.enAttente > 0 && <>{nombre(r.enAttente)} fichier{r.enAttente > 1 ? "s" : ""} en attente de téléchargement</>}
            {r.enAttente > 0 && r.enErreur > 0 && " · "}
            {r.enErreur > 0 && <span className="text-crit-ink">{nombre(r.enErreur)} en erreur</span>}
          </span>
          {relance && (
            <button type="button" className="bouton-second" disabled={relancer.isPending} onClick={() => relancer.mutate()}>
              {relancer.isPending ? "Relance…" : "Relancer les téléchargements"}
            </button>
          )}
          {relancer.error && <Erreur erreur={relancer.error} />}
        </p>
      )}

      {/* Galerie client (galerie.selfizee.fr) de l'événement choisi : Régie ou créneau booth */}
      {creneauBooth ? (
        <GalerieClient key={`booth:${creneauBooth.id}`} sorte="booth" id={creneauBooth.id} />
      ) : (
        !estBooth && /^\d+$/.test(evenement) && <GalerieClient key={evenement} sorte="evenement" id={Number(evenement)} />
      )}

      <div className="flex flex-wrap items-end justify-end gap-3">
        {!evenementId && (
          <label className="block w-56">
            <span className="etiquette">Événement</span>
            <select id="galerie-evenement" className="champ" value={evenement} onChange={(e) => changer(setEvenement)(e.target.value)}>
              {/* Les photos des événements booth n'y sont pas : elles se lisent chez Booth, créneau par créneau (groupe plus bas) */}
              <option value="">Tous les événements Régie</option>
              {r?.parEvenement.map((e) => (
                <option key={e.id} value={e.id}>
                  {libelleEvenement(e)} ({e.total})
                </option>
              ))}
              {r?.booth && r.booth.length > 0 && (
                <optgroup label="Événements booth (photos chez Booth)">
                  {r.booth.map((b) => (
                    <option key={b.id} value={`booth:${b.id}`}>
                      {libelleCreneauBooth(b)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}
        {!estBooth && (
          <label className="block w-48">
            <span className="etiquette">Type</span>
            <select id="galerie-type" className="champ" value={type} onChange={(e) => changer(setType)(e.target.value)}>
              <option value="">Tous</option>
              {r?.parType.map((t) => (
                <option key={t.type} value={t.type}>
                  {libelleTypeMedia(t.type)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block w-48">
          <span className="etiquette">Du</span>
          <input type="date" className="champ" value={du} onChange={(e) => changer(setDu)(e.target.value)} />
        </label>
        <label className="block w-48">
          <span className="etiquette">Au</span>
          <input type="date" className="champ" value={au} onChange={(e) => changer(setAu)(e.target.value)} />
        </label>
        {!estBooth && (
          <>
            <label className="block w-48">
              <span className="etiquette">Ventes</span>
              <select id="galerie-vente" className="champ" value={vente} onChange={(e) => changer(setVente)(e.target.value)}>
                <option value="">Toutes les séances</option>
                <option value="payee">Séances payées</option>
                <option value="sans">Sans vente</option>
              </select>
            </label>
            <FiltreImpression id="galerie-impression" valeur={impression} changer={changer(setImpression)} />
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={tests} onChange={(e) => changer(setTests)(e.target.checked)} />
              Montrer les séances de test
            </label>
          </>
        )}
      </div>

      {estBooth ? (
        creneauBooth ? (
          // Nouvelle clé à chaque filtre : la galerie booth repart de la première page
          <GalerieBooth key={`${creneauBooth.id}|${du}|${au}`} lieuId={lieuId} creneau={creneauBooth} du={du} au={au} />
        ) : resume.data ? (
          <Vide>Ce créneau booth n&apos;existe plus.</Vide>
        ) : (
          <Chargement />
        )
      ) : (
        <GrilleMedias
          liste={liste}
          page={page}
          setPage={setPage}
          voirManquants={impression === "manquants" ? undefined : () => changer(setImpression)("manquants")}
          vide={total === 0 ? `Aucun média reçu pour ${evenementId ? "cet événement" : "ce lieu"}. Ils arrivent quelques minutes après chaque séance sur la borne.` : "Aucun média ne correspond à ces filtres."}
        />
      )}
    </div>
  );
}

/**
 * Filtre « Impression » de la galerie et de la page « Photos » (retour du 11/12 : voir les photos achetées et
 * imprimées, et celles qui ne l'ont pas été). « Tirages manquants » : séance payée dont un tirage payé n'est pas parti
 * à l'imprimante (aucun, ou une partie).
 */
export function FiltreImpression({ id, valeur, changer }: { id: string; valeur: string; changer: (v: string) => void }) {
  return (
    <label className="block w-48">
      <span className="etiquette">Impression</span>
      <select id={id} className="champ" value={valeur} onChange={(e) => changer(e.target.value)}>
        <option value="">Toutes les séances</option>
        <option value="imprimee">Imprimées</option>
        <option value="manquants">Payées, tirages manquants</option>
      </select>
    </label>
  );
}

/** Tirages payés de la séance : imprimés + manquants */
const tiragesPayes = (i: NonNullable<MediaResume["impression"]>) => (i.tirages ?? 0) + i.manquants;
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const NOTE_IMPRESSION = "Tirages partis à l'imprimante : la borne ne signale pas encore un bourrage ou une fin de papier";

/** Badge d'impression d'une vignette : tirages imprimés, ou tirages payés qui ne sont pas sortis (orange). */
function BadgeImpression({ i }: { i: MediaResume["impression"] }) {
  if (!i) return null;
  if (i.manquants > 0) {
    return (
      <span
        className="rounded bg-warn-bg px-1.5 py-0.5 text-[0.65rem] font-semibold text-warn-ink"
        title={`Séance payée pour ${pluriel(tiragesPayes(i), "tirage")}, ${i.tirages ? `${i.tirages} seulement imprimé${i.tirages > 1 ? "s" : ""}` : "aucun imprimé"}`}
      >
        {i.tirages ? `Imprimée ${i.tirages}/${tiragesPayes(i)}` : "Non imprimée"}
      </span>
    );
  }
  if (!i.tirages) return null;
  return (
    <span className="rounded bg-ink/70 px-1.5 py-0.5 text-[0.65rem] font-medium text-white" title={`${pluriel(i.tirages, "tirage")} · ${NOTE_IMPRESSION}`}>
      Imprimée{i.tirages > 1 ? ` ×${i.tirages}` : ""}
    </span>
  );
}

/**
 * Grille de médias commune à la galerie d'un lieu et à la page « Photos » (tous lieux) : ventes sur les filtres,
 * vignettes (payée, imprimée, test), pages, et la fiche d'un média avec les flèches du clavier (y compris d'une page
 * à l'autre). `avecLieu` : le lieu sous chaque vignette (page tous lieux) ; `voirManquants` : passe au filtre des
 * séances payées aux tirages manquants (lien du compteur).
 */
export function GrilleMedias({ liste, page, setPage, vide, avecLieu = false, voirManquants }: {
  liste: UseQueryResult<PageMedias>;
  page: number;
  setPage: (p: number) => void;
  vide: ReactNode;
  avecLieu?: boolean;
  voirManquants?: () => void;
}) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  // Média à ouvrir une fois la page voisine chargée (flèches au bord d'une page)
  const [aOuvrir, setAOuvrir] = useState<"premier" | "dernier" | null>(null);
  const pages = liste.data ? Math.max(1, Math.ceil(liste.data.total / PAR_PAGE)) : 1;

  // Média voisin du média ouvert (flèches du clavier) : sur la page, sinon sur la page d'à côté
  const medias = useMemo(() => (liste.isPlaceholderData ? [] : (liste.data?.medias ?? [])), [liste.isPlaceholderData, liste.data]);
  const rang = ouvert ? medias.findIndex((m) => m.uuid === ouvert) : -1;
  const voisin = (sens: -1 | 1) => {
    if (rang < 0) return;
    const cible = medias[rang + sens];
    if (cible) return setOuvert(cible.uuid);
    const autre = page + sens;
    if (autre < 1 || autre > pages) return;
    setAOuvrir(sens > 0 ? "premier" : "dernier");
    setPage(autre);
  };
  // Page voisine en échec : on n'attend plus (sinon une fiche s'ouvrirait toute seule au prochain chargement)
  const enEchec = liste.isError;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enEchec) setAOuvrir(null);
  }, [enEchec]);
  useEffect(() => {
    if (!aOuvrir || !medias.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOuvert((aOuvrir === "premier" ? medias[0] : medias[medias.length - 1]).uuid);
    setAOuvrir(null);
  }, [aOuvrir, medias]);

  return (
    <>
      {/* Liste vide sans aucune séance payée : « 0 séance payée · 0,00 € » laissait croire que le lieu n'avait rien vendu,
          alors que ses ventes pouvaient être celles d'un événement booth (retour du 24/12) */}
      {liste.data && (liste.data.total > 0 || liste.data.ventes.seancesPayees > 0) && (
        <p className="text-sm text-ink-2">
          <span className="font-semibold tabular text-ink">{nombre(liste.data.ventes.seancesPayees)}</span> séance{liste.data.ventes.seancesPayees > 1 ? "s" : ""} payée
          {liste.data.ventes.seancesPayees > 1 ? "s" : ""} · <span className="font-semibold tabular text-ink">{euros(liste.data.ventes.montantTtcCents)}</span> encaissés
          <span className="text-ink-muted"> (parmi ces photos : ventes acceptées, hors cartes de test)</span>
          {liste.data.ventes.tiragesManquants > 0 && (
            <>
              {" · "}
              {voirManquants ? (
                <button type="button" className="font-medium text-warn-ink underline-offset-2 hover:underline" onClick={voirManquants}>
                  {pluriel(liste.data.ventes.tiragesManquants, "séance payée")} avec des tirages non imprimés
                </button>
              ) : (
                <span className="font-medium text-warn-ink">{pluriel(liste.data.ventes.tiragesManquants, "séance payée")} avec des tirages non imprimés</span>
              )}
            </>
          )}
        </p>
      )}

      {liste.error ? (
        <Erreur erreur={liste.error} />
      ) : !liste.data ? (
        <Chargement />
      ) : liste.data.medias.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <>
          <ul className={`grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 ${liste.isPlaceholderData ? "opacity-60" : ""}`}>
            {liste.data.medias.map((m) => (
              <li key={m.uuid}>
                <button
                  type="button"
                  onClick={() => setOuvert(m.uuid)}
                  className="group relative block w-full overflow-hidden rounded-md border border-line bg-surface-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  title={`${libelleTypeMedia(m.type)} · ${dateHeure(m.datePhoto)}`}
                >
                  <Vignette m={m} />
                  <span className="absolute bottom-1 left-1 flex gap-1">
                    <span className="rounded bg-ink/70 px-1.5 py-0.5 text-[0.65rem] font-medium text-white">{libelleTypeMedia(m.type)}</span>
                    {m.test && <span className="rounded bg-warn-bg px-1.5 py-0.5 text-[0.65rem] font-medium text-warn-ink">test</span>}
                  </span>
                  <span className="absolute top-1 right-1 flex flex-col items-end gap-1">
                    {m.venteSeance && (
                      <span
                        className="rounded bg-ok-bg px-1.5 py-0.5 text-[0.65rem] font-semibold text-ok-ink"
                        title={`Séance payée${m.venteSeance.paiements > 1 ? ` (${m.venteSeance.paiements} paiements)` : ""}${
                          m.venteSeance.approximatif ? " · rapprochée par l'heure : paiement de cette borne juste après la prise de vue" : ""
                        }`}
                      >
                        Payée · {euros(m.venteSeance.montantTtcCents)}
                      </span>
                    )}
                    <BadgeImpression i={m.impression} />
                  </span>

                </button>
                {avecLieu && m.lieu && (
                  <Link href={`/lieux/${m.lieu.id}?onglet=photos`} className="mt-1 block truncate text-xs font-medium text-ink hover:text-accent" title={m.lieu.ville ? `${m.lieu.enseigne}, ${m.lieu.ville}` : m.lieu.enseigne}>
                    {m.lieu.enseigne}
                  </Link>
                )}
                <p className={`${avecLieu ? "" : "mt-1 "}truncate text-xs text-ink-muted`}>{m.datePhoto ? dateHeure(m.datePhoto) : "Date inconnue"}</p>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="bouton-second" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                ← Précédents
              </button>
              <span className="text-ink-2">
                Page {page} / {pages} · {nombre(liste.data.total)} médias
              </span>
              <button type="button" className="bouton-second" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Suivants →
              </button>
            </div>
          )}
        </>
      )}

      {ouvert && (
        <DetailMedia
          uuid={ouvert}
          onFermer={() => {
            setOuvert(null);
            setAOuvrir(null);
          }}
          precedent={rang > 0 || page > 1 ? () => voisin(-1) : undefined}
          suivant={rang >= 0 && (rang < medias.length - 1 || page < pages) ? () => voisin(1) : undefined}
          position={rang >= 0 && liste.data ? `${(page - 1) * PAR_PAGE + rang + 1} / ${nombre(liste.data.total)}` : undefined}
        />
      )}
    </>
  );
}

function Vignette({ m }: { m: MediaResume }) {
  if (m.vignette) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={m.vignette} alt="" className="aspect-square w-full object-cover transition group-hover:scale-105" />;
  }
  return (
    <span className="flex aspect-square w-full flex-col items-center justify-center gap-1 text-ink-muted">
      <span aria-hidden className="text-3xl">{m.video ? "▶" : m.statut === "TELECHARGE" ? "🖼" : "⏳"}</span>
      <span className="px-2 text-center text-[0.7rem]">{m.video && m.statut === "TELECHARGE" ? "Vidéo" : m.statut === "PURGE" ? suppression(m).court : STATUTS[m.statut]}</span>
    </span>
  );
}

/** Largeur de la fenêtre d'un média (classeLargeur de sa Modale, à partir d'une tablette), pour placer les flèches */
const LARGEUR_FICHE = "min(72rem, 100vw - 8rem)";

/**
 * Fiche d'un média ; `precedent` / `suivant` : flèches ← → du clavier, flèches sur les côtés et glissement du doigt,
 * absents au bout de la liste.
 */
function DetailMedia({ uuid, onFermer, precedent, suivant, position }: { uuid: string; onFermer: () => void; precedent?: () => void; suivant?: () => void; position?: string }) {
  const relance = usePerm("medias.manage");
  const client = useQueryClient();
  const detail = useQuery({ queryKey: ["media", uuid], queryFn: () => api<MediaDetail>(`/medias/${uuid}`) });
  const m = detail.data;
  const relancer = useMutation({
    mutationFn: () => api<{ relances: number }>(`/medias/${uuid}/relancer`, { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["media", uuid] }).then(() => client.invalidateQueries({ queryKey: ["medias"] })),
  });
  const [url, setUrl] = useState<string | null>(null);
  const [erreurFichier, setErreurFichier] = useState<unknown>(null);

  // Flèches gauche / droite : média précédent / suivant (pas pendant une saisie ni sur le lecteur vidéo)
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const cible = e.target as HTMLElement | null;
      if (cible && (cible.tagName === "VIDEO" || cible.tagName === "INPUT" || cible.tagName === "SELECT" || cible.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowLeft" && precedent) {
        e.preventDefault();
        precedent();
      } else if (e.key === "ArrowRight" && suivant) {
        e.preventDefault();
        suivant();
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [precedent, suivant]);
  // Nouveau média : on oublie le fichier du précédent
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(null);
    setErreurFichier(null);
  }, [uuid]);

  // Le fichier en taille réelle, lu avec le jeton ; l'URL d'objet est libérée à la fermeture
  useEffect(() => {
    if (!m || m.statut !== "TELECHARGE") return;
    let actif = true;
    let courante: string | null = null;
    fichierProtege(`/medias/${uuid}/fichier`)
      .then((u) => {
        if (!actif) return URL.revokeObjectURL(u);
        courante = u;
        setUrl(u);
      })
      .catch((e) => actif && setErreurFichier(e));
    return () => {
      actif = false;
      if (courante) URL.revokeObjectURL(courante);
    };
  }, [uuid, m]);

  const titre = m ? `${libelleTypeMedia(m.type)} · ${m.datePhoto ? dateHeure(m.datePhoto) : m.filename}` : "Média";
  // Sur téléphone : glisser le doigt pour passer au média voisin (retour du 11/12)
  const glisser = useGlissement(precedent, suivant);

  return (
    // Fenêtre très large et photo à hauteur d'écran (retour du 04/12 : la photo était trop petite) ; à partir d'une
    // tablette, 4rem de marge de chaque côté pour les flèches posées à l'extérieur de la fenêtre
    <Modale titre={titre} ouverte onFermer={onFermer} classeLargeur="w-[calc(100vw-2rem)] sm:w-[min(72rem,calc(100vw-8rem))]">
      <div className="p-4" {...glisser}>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
          {/* Flèches à gauche et à droite de la fenêtre (retours du 04/12 : ni en bas, ni sur la photo), présentes aussi
              pendant le chargement du média suivant pour enchaîner les clics */}
          {precedent && <FlecheModale sens="precedent" onClick={precedent} largeur={LARGEUR_FICHE} libelle="Média précédent (←)" />}
          {suivant && <FlecheModale sens="suivant" onClick={suivant} largeur={LARGEUR_FICHE} libelle="Média suivant (→)" />}
          <div className="flex min-h-64 items-center justify-center rounded-md bg-surface-2">
            {detail.error ? (
              <Erreur erreur={detail.error} />
            ) : !m ? (
              <Chargement />
            ) : m.statut !== "TELECHARGE" ? (
              <p className="max-w-sm p-6 text-center text-sm text-ink-muted">
                {m.statut === "PURGE" ? suppression(m).long : `${STATUTS[m.statut]}${m.derniereErreur ? ` : ${m.derniereErreur}` : ""}`}
              </p>
            ) : erreurFichier ? (
              <Erreur erreur={erreurFichier} />
            ) : !url ? (
              <Chargement texte="Chargement du fichier…" />
            ) : m.video ? (
              <video src={url} controls className="max-h-[calc(100vh-12rem)] w-full rounded-md" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" className="max-h-[calc(100vh-12rem)] w-full rounded-md object-contain" />
            )}
          </div>
          {m && (
            <dl className="space-y-2 text-sm">
              <Ligne l="Lieu">
                {m.lieu ? (
                  <Link href={`/lieux/${m.lieu.id}?onglet=photos`} className="text-accent hover:underline">
                    {m.lieu.enseigne}
                    {m.lieu.ville ? `, ${m.lieu.ville}` : ""}
                  </Link>
                ) : (
                  <span className="text-warn-ink">Inconnu</span>
                )}
              </Ligne>
              <Ligne l="Événement">{m.evenement ? libelleEvenement(m.evenement) : <span className="text-warn-ink">Inconnu ({m.codeEvent})</span>}</Ligne>
              <Ligne l="Borne">{m.borne}</Ligne>
              <Ligne l="Prise de vue">{dateHeure(m.datePhoto)}</Ligne>
              {/* Pas de nom de fichier (retour du 04/12 : il ne servait à rien ici) */}
              {m.test && (
                <Ligne l="Séance">
                  <Badge ton="warn">Séance de test</Badge>
                </Ligne>
              )}
              <Ligne l="Vente">
                {m.vente ? (
                  <>
                    {sansAchat(m.vente) ? (
                      <span title="Photo validée sans paiement : ce n'est pas une vente">
                        Sans achat{m.vente.gratuite ? ` · ${GRATUITES[m.vente.gratuite] ?? m.vente.gratuite.toLowerCase()}` : ""}
                      </span>
                    ) : (
                      <>
                        {euros(m.vente.montantTtcCents)} · {libelleMoyen(m.vente.moyenPaiement, m.vente.statut)} ·{" "}
                        {m.vente.paiements ? (
                          <span className="font-medium text-ok-ink">Payée{m.vente.paiements > 1 ? ` (${m.vente.paiements} paiements)` : ""}</span>
                        ) : (
                          <span className="font-medium text-warn-ink">Non payée · {STATUTS_VENTE[m.vente.statut] ?? m.vente.statut.toLowerCase()}</span>
                        )}
                        {!!m.vente.tentatives && m.vente.tentatives > (m.vente.paiements ?? 0) && (
                          <span className="block text-xs text-ink-muted">
                            {m.vente.tentatives} passages au terminal pour cette séance (tentatives sans réponse, refusées ou annulées comprises)
                          </span>
                        )}
                      </>
                    )}
                    <span className="block text-xs text-ink-muted">
                      {dateHeure(m.vente.horodatage)}
                      {m.vente.approximatif && <span title="Sans identifiant de séance : le paiement de cette borne juste après la prise de vue"> · rapprochée par l&apos;heure</span>}
                    </span>
                  </>
                ) : m.photoUuid ? (
                  <span className="text-ink-muted">Aucune vente</span>
                ) : (
                  // Sans le JSON de la séance, pas de photo_uuid : ni vente, ni parcours, ni page souvenir (retour de Seb du 13/11)
                  <span className="text-ink-muted">
                    {m.dataStatut === "ERREUR"
                      ? `JSON de la séance illisible ou introuvable chez PikCloud${m.derniereErreur ? ` : ${m.derniereErreur}` : ""}`
                      : m.dataStatut === "A_TELECHARGER"
                        ? "JSON de la séance annoncé par PikCloud, téléchargement en cours"
                        : "PikCloud n'a envoyé que la photo, pas le JSON de la séance : la vente ne peut pas être retrouvée"}
                  </span>
                )}
              </Ligne>
              {(m.jsonRecu || m.numeriqueSeul || m.impression?.tirages != null) && (
                <Ligne l="Impression">
                  <LigneImpression m={m} />
                </Ligne>
              )}
              {m.envois && m.envois.adresses > 0 && (
                <Ligne l="E-mails">
                  <span>
                    {m.envois.envoyes} envoyé{m.envois.envoyes > 1 ? "s" : ""} sur {m.envois.adresses} adresse{m.envois.adresses > 1 ? "s" : ""}
                    {m.envois.enAttente > 0 && ` · ${m.envois.enAttente} en attente`}
                    {m.envois.borne > 0 && <span className="block text-xs text-ink-muted">{m.envois.borne} tapée{m.envois.borne > 1 ? "s" : ""} sur la borne</span>}
                  </span>
                </Ligne>
              )}
              {m.parcours && <Ligne l="Parcours invité">{m.parcours.issue} · {m.parcours.dureeS} s</Ligne>}

              {m.pageSouvenir && (
                <Ligne l="Page souvenir">
                  <a href={m.pageSouvenir} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline" title="La page que l'invité ouvre en scannant le QR du tirage">
                    Ouvrir la page souvenir <span aria-hidden>↗</span>
                  </a>
                </Ligne>
              )}
              {m.photoUuid && (
                <Ligne l="photo_uuid">
                  <span className="break-all font-mono text-xs">{m.photoUuid}</span>
                </Ligne>
              )}
            </dl>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {position && (
            <span className="mr-auto text-sm text-ink-2">
              <span className="tabular">{position}</span>
              <span className="hidden text-xs text-ink-muted sm:inline"> · aussi avec les flèches ← → du clavier</span>
              <span className="text-xs text-ink-muted sm:hidden"> · glissez pour changer</span>
            </span>
          )}
          {/* Un fichier supprimé ne se retélécharge pas */}
          {m && m.statut !== "TELECHARGE" && m.statut !== "PURGE" && relance && (
            <button type="button" className="bouton-second" disabled={relancer.isPending} onClick={() => relancer.mutate()} title="Remet le fichier en attente : le téléchargement repart tout de suite">
              {relancer.isPending ? "Relance…" : "Relancer le téléchargement"}
            </button>
          )}
          {m?.statut === "TELECHARGE" && (
            <button type="button" className="bouton-second" onClick={() => telecharger(`/medias/${uuid}/fichier?telecharger=1`)}>
              <span aria-hidden>↓</span> Télécharger
            </button>
          )}
          <button type="button" className="bouton" onClick={onFermer}>
            Fermer
          </button>
        </div>
      </div>
    </Modale>
  );
}

/** Impression de la séance dans la fiche : tirages imprimés (date, imprimante), ou tirages payés pas sortis. */
function LigneImpression({ m }: { m: MediaDetail }) {
  const i = m.impression;
  if (m.numeriqueSeul) return <span>Achat numérique seul, sans tirage</span>;
  if (!i || i.tirages === null) return <span className="text-ink-muted">Pas renseignée par la borne</span>;
  return (
    <span>
      {i.manquants > 0 ? (
        <span className="font-medium text-warn-ink">
          {i.tirages ? `${i.tirages} imprimé${i.tirages > 1 ? "s" : ""} sur ${pluriel(tiragesPayes(i), "tirage")} payé${tiragesPayes(i) > 1 ? "s" : ""}` : `Payée, non imprimée (${pluriel(tiragesPayes(i), "tirage")} payé${tiragesPayes(i) > 1 ? "s" : ""})`}
        </span>
      ) : i.tirages > 0 ? (
        <span title={NOTE_IMPRESSION}>
          Imprimée · {pluriel(i.tirages, "tirage")}
          {m.datePrint && ` · ${dateHeure(m.datePrint)}`}
        </span>
      ) : (
        <span>Pas imprimée</span>
      )}
      {m.imprimante && <span className="block text-xs text-ink-muted">Imprimante : {m.imprimante}</span>}
    </span>
  );
}

function Ligne({ l, children }: { l: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{l}</dt>
      <dd className="flex flex-wrap items-center gap-1">{children}</dd>
    </div>
  );
}
