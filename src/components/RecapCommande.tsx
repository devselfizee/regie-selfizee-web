"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ErreurApi, fichierProtege, telecharger, type RecapVente } from "@/lib/api";
import { CHIFFRES_WALLET, chiffresPeutEtreWallet, dateHeure, euros, GRATUITES, libelleMoyen } from "@/lib/format";
import { Badge, Chargement, Erreur } from "./Etat";
import { Gate, usePerm } from "@/lib/perms";
import { COTES_REFUS, libelleCause } from "@/lib/causesRefus";

// Récapitulatif d'une commande (demande de Sébastien, comme boothpay) : la photo, le paiement,
// les autres paiements de la séance, les remboursements et le parcours de l'invité.

export const STATUTS_PAIEMENT: Record<string, { libelle: string; ton: "ok" | "warn" | "crit" | "neutre" }> = {
  ACCEPTEE: { libelle: "Acceptée", ton: "ok" },
  REFUSEE: { libelle: "Refusée", ton: "crit" },
  ANNULEE: { libelle: "Annulée", ton: "neutre" },
  EXPIREE: { libelle: "Sans réponse du terminal", ton: "warn" },
  OFFERTE: { libelle: "Tirage offert (non débité)", ton: "warn" },
  REMBOURSEE: { libelle: "Remboursement", ton: "neutre" },
};

const ETAPES: Record<string, string> = {
  cadre: "Cadre choisi", prise: "Prise", photo: "Photo prise", revelation: "Photo vue", offre: "Offre vue",
  paiement: "Paiement affiché", paiement_demande: "Paiement demandé", impression: "Imprimée",
};

const secondes = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const enS = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : `${secondes.format(ms / 1000)} s`);

/** Temps de ce paiement au terminal et cause d'un refus (demande des bornes du 23/12/2026) */
function AuTerminal({ t }: { t: NonNullable<RecapVente["terminal"]> }) {
  // Sans l'heure de lecture de la carte : « Payer → verdict », temps de l'invité compris
  const mesures = [
    ["Présentation de la carte", enS(t.presentationMs)],
    t.autorisationMs !== null && t.autorisationMs !== undefined ? ["Carte lue → verdict", enS(t.autorisationMs)] : ["Payer → verdict", enS(t.payerVerdictMs)],
    ["Enregistrement", enS(t.enregistrementMs)],
  ].filter((m): m is [string, string] => !!m[1]);
  return (
    <div className="border-t border-line pt-4 text-sm">
      <h3 className="mb-2 text-xs font-medium text-ink-2">Au terminal de paiement</h3>
      {t.cause && (
        <p className={`mb-2 ${t.cote === "nous" ? "font-medium text-bad" : ""}`}>
          Cause du refus : {libelleCause(t.cause)}
          <span className="text-ink-muted"> · {COTES_REFUS[t.cote ?? "autre"]}</span>
        </p>
      )}
      {mesures.length > 0 && (
        <dl className="grid grid-cols-3 gap-3">
          {mesures.map(([libelle, valeur]) => (
            <div key={libelle}>
              <dt className="text-xs text-ink-2">{libelle}</dt>
              <dd className="font-semibold tabular">{valeur}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Info({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.7rem] font-medium uppercase tracking-wide text-ink-muted">{libelle}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

/**
 * Télécharger la photo d'une vente d'événement booth (retour du 24/12) : le fichier d'origine, que l'API relaie depuis
 * Booth où la photo reste. Le temps de la lecture chez Booth, le bouton le dit.
 */
function BoutonPhotoBooth({ venteId }: { venteId: string }) {
  const [enCours, setEnCours] = useState(false);
  return (
    <Gate perm="medias.view">
      <button
        type="button"
        disabled={enCours}
        className="mt-3 rounded-md bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20 disabled:opacity-60"
        onClick={() => {
          setEnCours(true);
          telecharger(`/ventes/${venteId}/photo-booth`)
            .catch((e) => alert(e instanceof ErreurApi && e.corps.message ? e.message : "Le fichier n'a pas pu être téléchargé."))
            .finally(() => setEnCours(false));
        }}
      >
        <span aria-hidden>↓</span> {enCours ? "Téléchargement…" : "Télécharger la photo"}
      </button>
    </Gate>
  );
}

/** Photo ou vidéo de la séance : la vignette tout de suite, le fichier en grand lu avec le jeton */
function PhotoSeance({ v }: { v: RecapVente }) {
  const [grande, setGrande] = useState<string | null>(null);
  // Image qui n'a pas pu se charger (vignette Booth en 404) : on affiche la raison à la place
  const [echec, setEchec] = useState<string | null>(null);
  const uuid = v.media?.uuid;
  useEffect(() => {
    if (!uuid) return;
    let url: string | null = null;
    let fini = false;
    fichierProtege(`/medias/${uuid}/fichier`)
      .then((u) => {
        url = u;
        if (!fini) setGrande(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => undefined); // la vignette reste affichée
    return () => {
      fini = true;
      if (url) URL.revokeObjectURL(url);
      setGrande(null);
    };
  }, [uuid]);
  const alt = `Photo de la séance ${v.seance.code}`;
  // Télécharger le média (retour du 18/12) : seulement quand le fichier est là (lu avec le jeton), comme dans la galerie
  const boutonTelecharger = uuid && grande && (
    <button
      type="button"
      className="mt-3 rounded-md bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20"
      onClick={() => telecharger(`/medias/${uuid}/fichier?telecharger=1`).catch(() => alert("Le fichier n'a pas pu être téléchargé."))}
    >
      <span aria-hidden>↓</span> Télécharger {v.media?.video ? "la vidéo" : "la photo"}
    </button>
  );
  if (v.media?.video && grande)
    return (
      <div className="flex flex-col items-center">
        <video src={grande} controls playsInline className="max-h-80 w-auto rounded shadow-lg" aria-label={alt} />
        {boutonTelecharger}
      </div>
    );
  const src = grande ?? v.photoUrl;
  if (src && echec !== src) {
    return (
      <div className="flex flex-col items-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- vignette (data URL), fichier de l'API (blob) ou vignette chez Booth */}
        <img src={src} alt={alt} onError={() => setEchec(src)} className="max-h-80 w-auto rounded shadow-lg" />
        {boutonTelecharger}
        {/* Événement booth : pas de fichier dans la Régie, l'image affichée est la vignette de Booth */}
        {!boutonTelecharger && v.photoBoothTelechargeable && <BoutonPhotoBooth venteId={v.id} />}
      </div>
    );
  }
  return (
    <p className="max-w-xs text-center text-sm text-white/70">
      {v.raisonSansPhoto ??
        (v.photoUuid ? "Photo pas encore reçue de PikCloud (ou purgée) pour cette séance." : "Pas de photo liée à ce paiement : la borne n'a pas envoyé son identifiant PikCloud.")}
    </p>
  );
}

export function RecapCommande({ id, onRembourser }: { id: string; onRembourser?: (v: RecapVente) => void }) {
  const { data: v, error } = useQuery({ queryKey: ["ventes", "recap", id], queryFn: () => api<RecapVente>(`/ventes/${id}`) });
  const voitBornes = usePerm("bornes.view");
  if (error) return <Erreur erreur={error} />;
  if (!v) return <Chargement />;

  const statut = STATUTS_PAIEMENT[v.statut] ?? { libelle: v.statut, ton: "neutre" as const };
  const gratuite = v.gratuite || (v.statut === "ACCEPTEE" && v.moyenPaiement === "AUCUN");
  const encaissee = v.statut === "ACCEPTEE" && !gratuite && v.montantTtcCents > 0;
  const remboursable = encaissee && v.montantTtcCents > v.rembourseCents;
  const autres = v.seance.paiements.filter((p) => p.id !== v.id);

  return (
    <div className="-m-4">
      {/* Photo de la séance : média reçu de PikCloud (table medias, lien par photo_uuid), vignette puis taille réelle */}
      <div className="flex min-h-40 items-center justify-center bg-[#1c1630] p-4">
        <PhotoSeance v={v} />
      </div>

      <div className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className={`text-3xl font-semibold tabular ${encaissee ? "" : "text-ink-muted"}`}>{euros(v.montantTtcCents)}</div>
            <div className="text-xs text-ink-2 tabular">
              {encaissee ? `HT ${euros(v.montantHtCents)} · TVA ${euros(v.montantTtcCents - v.montantHtCents)} · TTC` : "demandés, non encaissés"}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            {!gratuite && <Badge ton={statut.ton}>{statut.libelle}</Badge>}
            {v.encaissement === "INCERTAIN" && <Badge ton="warn">À rapprocher</Badge>}
            {v.carteTest && <Badge ton="warn">Carte de test · {v.carteTest} : hors chiffres</Badge>}
            {gratuite && <Badge ton="neutre">Sans action{v.gratuite ? ` — ${GRATUITES[v.gratuite] ?? v.gratuite.toLowerCase()}` : ""}</Badge>}
            {v.lieu?.parc === "CLIENT" && <Badge ton="neutre">Parc client</Badge>}
            {v.lieu?.parc === "TEST" && <Badge ton="warn">Parc test</Badge>}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 text-sm">
          <Info libelle="Date">{dateHeure(v.horodatage)}</Info>
          <Info libelle="Lieu">
            {v.lieu ? <Link className="hover:underline" href={`/lieux/${v.lieu.id}`}>{v.lieu.enseigne}</Link> : <span className="text-ink-muted">non affectée</span>}
            {v.parcours?.evenement && <span className="text-ink-muted"> · {v.parcours.evenement}</span>}
          </Info>
          <Info libelle="Quantité">
            {v.nbTirages} impression{v.nbTirages > 1 ? "s" : ""}
            <span className="text-ink-muted"> · {v.produitLibelle ?? v.produitCode}</span>
          </Info>
          <Info libelle="Borne">
            {voitBornes ? <Link className="hover:underline" href={`/bornes/${v.borne.id}`}>{v.borne.identifiant}</Link> : v.borne.identifiant}
            <span className="text-ink-muted"> · {v.borne.gamme.libelle}</span>
          </Info>
          <Info libelle="Paiement">
            {libelleMoyen(v.moyenPaiement, v.statut)}
            <span className="block text-xs text-ink-muted">{v.typeModule.libelle}{v.module?.identifiantPrestataire ? ` · TID ${v.module.identifiantPrestataire}` : ""}</span>
          </Info>
          <Info libelle="Carte">
            {v.carteFin ? <span className="font-mono">•••• {v.carteFin}</span> : <span className="text-ink-muted">—</span>}
            {v.carteFin && chiffresPeutEtreWallet(v.moyenPaiement) && <span className="block text-xs text-ink-muted">{CHIFFRES_WALLET}</span>}
          </Info>
          <Info libelle="N° d'autorisation">{v.referenceMonetique ? <span className="font-mono">{v.referenceMonetique}</span> : <span className="text-ink-muted">—</span>}</Info>
          <Info libelle="N° de séquence">{v.referenceSequence ? <span className="font-mono">{v.referenceSequence}</span> : <span className="text-ink-muted">—</span>}</Info>
          {v.codesUtilises.length > 0 && (
            <div className="col-span-2">
              <Info libelle={v.codesUtilises.length > 1 ? "Codes de remise" : "Code de remise"}>
                {v.codesUtilises.map((c, i) => (
                  <span key={c.code}>
                    {i > 0 && " · "}
                    {c.id ? (
                      <Link className="font-mono hover:underline" href={`/codes?q=${c.code}&id=${c.id}`}>{c.code}</Link>
                    ) : (
                      <span className="font-mono">{c.code}</span>
                    )}
                    <span className="text-ink-muted"> ({c.remise})</span>
                  </span>
                ))}
              </Info>
            </div>
          )}
          {v.lienBooth && (
            <div className="col-span-2">
              <Info libelle="Photo chez Booth">
                <a href={v.lienBooth} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                  Voir chez Booth ↗
                </a>
                <span className="block text-xs text-ink-muted">
                  Événement booth : la photo reste chez Booth. Sa première ouverture compte un scan dans les statistiques de Booth.
                </span>
              </Info>
            </div>
          )}
          {v.pageSouvenir && (
            <div className="col-span-2">
              <Info libelle="Page souvenir">
                <a href={v.pageSouvenir} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                  Ouvrir la page souvenir ↗
                </a>
              </Info>
            </div>
          )}
          <div className="col-span-2">
            <Info libelle="Transaction">
              <span className="font-mono text-xs">{v.transactionIdModule}</span>
              {v.motif && <span className="text-ink-muted"> · motif : {v.motif.toLowerCase()}</span>}
            </Info>
          </div>
        </dl>

        {autres.length > 0 && (
          <div className="border-t border-line pt-4 text-sm">
            <h3 className="mb-2 text-xs font-medium text-ink-2">Autres paiements de la séance {v.seance.code.split("-").pop()}</h3>
            <ul className="space-y-1">
              {autres.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 tabular">
                  <span>
                    {dateHeure(p.horodatage)} · {p.produitLibelle ?? p.produitCode}
                    <span className="text-ink-muted"> · {STATUTS_PAIEMENT[p.statut]?.libelle ?? p.statut}</span>
                  </span>
                  <span>{euros(p.montantTtcCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {v.remboursements.length > 0 && (
          <div className="border-t border-line pt-4 text-sm">
            <h3 className="mb-2 text-xs font-medium text-ink-2">Remboursements</h3>
            <ul className="space-y-1">
              {v.remboursements.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 tabular">
                  <span>{dateHeure(r.horodatage)}{r.motif && <span className="text-ink-muted"> · {r.motif}</span>}</span>
                  <span className="text-bad">− {euros(r.montantTtcCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {v.terminal && <AuTerminal t={v.terminal} />}

        {v.parcours && (
          <div className="border-t border-line pt-4 text-sm">
            <h3 className="mb-2 text-xs font-medium text-ink-2">
              Parcours de l&apos;invité · {Math.round(v.parcours.dureeS / 6) / 10} min{v.parcours.cadre ? ` · cadre ${v.parcours.cadre}` : ""}
            </h3>
            <ol className="flex flex-wrap gap-1">
              {Object.entries(ETAPES).map(([cle, libelle]) => (
                <li key={cle}>
                  <Badge ton={v.parcours!.etapes[cle] ? "ok" : "neutre"}>{libelle}</Badge>
                </li>
              ))}
            </ol>
          </div>
        )}

        {remboursable && onRembourser && (
          <Gate perm="paiements.rembourser">
            <div className="border-t border-line pt-4">
              <button type="button" className="bouton-second" onClick={() => onRembourser(v)}>Rembourser</button>
            </div>
          </Gate>
        )}
      </div>
    </div>
  );
}
