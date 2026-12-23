"use client";

import { useEffect, useRef, useState } from "react";
import type { FicheEvenementLieu, GrilleTarifs, LotJeu, ReglagesEvenement } from "@/lib/api";
import { euros } from "@/lib/format";
import { EditeurGrille, erreursGrille } from "../GrilleTarifs";
import { Segments } from "../EvenementsLieu";
import { Interrupteur, Ligne } from "./Blocs";

// Blocs 4 à 6 de la page d'un événement (maquettes du 10/11/2026) : tarifs (ceux du lieu, propres à
// l'événement, ou gratuit), options à la borne, page souvenir (carte à gratter, réimpression).
// « +1 pour un pote » n'est pas une option : c'est un tarif.

type Tarifs = ReglagesEvenement["tarifs"];
type Maj = (p: Partial<Tarifs>) => void;

/** Segments « Ceux du lieu / Propres à l'événement / Gratuit » (en-tête du bloc Tarifs). */
export function ChoixTarifs({ t, maj, tarifsLieu }: { t: Tarifs; maj: Maj; tarifsLieu: FicheEvenementLieu["tarifsLieu"] }) {
  return (
    <Segments<"lieu" | "propres" | "gratuit">
      libelle="Tarifs de l'événement"
      valeur={t.gratuit ? "gratuit" : t.herite ? "lieu" : "propres"}
      // Gratuit : la grille (du lieu ou propre) reste enregistrée, on la retrouve en repassant en payant
      onChange={(v) => maj(v === "gratuit" ? { gratuit: true } : v === "lieu" ? { gratuit: false, herite: true, ...tarifsLieu.grille } : { gratuit: false, herite: false })}
      choix={[
        { cle: "lieu", libelle: "Ceux du lieu" },
        { cle: "propres", libelle: "Propres à l'événement" },
        { cle: "gratuit", libelle: "Gratuit", aide: "La borne ne fait rien payer : les tirages sont offerts" },
      ]}
    />
  );
}

/** Bloc « 4 · Tarifs » : la grille en cases ; propres à l'événement, un clic sur un prix le modifie. */
export function TarifsEvenement({ t, maj, tarifsLieu, enseigne }: { t: Tarifs; maj: Maj; tarifsLieu: FicheEvenementLieu["tarifsLieu"]; enseigne: string }) {
  const [edition, setEdition] = useState<string | null>(null);
  const [complet, setComplet] = useState(false);
  const g: GrilleTarifs = t.herite ? tarifsLieu.grille : t;
  const majGrille = (p: Partial<GrilleTarifs>) => maj({ paliers: g.paliers, palierMisEnAvant: g.palierMisEnAvant, libelleMisEnAvant: g.libelleMisEnAvant, plusUnCents: g.plusUnCents, numeriqueCents: g.numeriqueCents, ...p });
  const cases = [
    ...g.paliers.map((p, i) => ({
      cle: `p${p.de}`,
      libelle: p.de === 1 ? "1 tirage" : `dès ${p.de}`,
      cents: p.prixCents,
      avant: g.palierMisEnAvant === p.de,
      changer: (c: number) => majGrille({ paliers: g.paliers.map((x, j) => (j === i ? { ...x, prixCents: c } : x)) }),
      // Le premier palier (prix unitaire) ne se retire pas
      retirer: i > 0 ? () => majGrille({ paliers: g.paliers.filter((_, j) => j !== i), palierMisEnAvant: g.palierMisEnAvant === p.de ? null : g.palierMisEnAvant }) : null,
    })),
    { cle: "pote", libelle: "+1 pour un pote", cents: g.plusUnCents, avant: false, changer: (c: number) => majGrille({ plusUnCents: c }), retirer: null },
    { cle: "numerique", libelle: "Version numérique", cents: g.numeriqueCents, avant: false, changer: (c: number) => majGrille({ numeriqueCents: c }), retirer: null },
  ];
  const dernier = g.paliers[g.paliers.length - 1];
  // Nouveau palier : une quantité de plus que le dernier, même prix ; sa case s'ouvre pour saisir le prix
  const ajouter = () => {
    majGrille({ paliers: [...g.paliers, { de: dernier.de + 1, prixCents: dernier.prixCents }] });
    setEdition(`p${dernier.de + 1}`);
  };
  const erreurs = t.herite ? [] : erreursGrille(g);
  if (t.gratuit)
    return (
      <div className="rounded-lg border border-line bg-surface-2 px-4 py-3">
        <p className="text-lg font-semibold">Gratuit</p>
        <p className="mt-0.5 text-sm text-ink-2">
          La borne ne fait rien payer pendant cet événement : les tirages sont offerts. Les tarifs {t.herite ? "du lieu" : "propres à l'événement"} restent
          enregistrés et reviennent en choisissant « {t.herite ? "Ceux du lieu" : "Propres à l'événement"} ».
        </p>
      </div>
    );
  return (
    <div>
      <ul className="flex flex-wrap gap-3">
        {cases.map((c) => (
          <li key={c.cle} className="relative">
            <button
              type="button"
              disabled={t.herite}
              onClick={() => setEdition(c.cle)}
              title={t.herite ? undefined : "Cliquer pour modifier le prix"}
              className={`min-w-[7.5rem] rounded-lg border px-3 py-2 text-left disabled:cursor-default ${c.avant ? "border-accent bg-accent/5" : "border-line"} ${t.herite ? "" : "hover:border-accent"}`}
            >
              <span className={`block text-xs ${c.avant ? "font-semibold text-accent" : "text-ink-2"}`}>{c.avant ? `★ ${c.libelle}` : c.libelle}</span>
              {edition === c.cle ? (
                <input
                  autoFocus
                  type="number"
                  min={0}
                  step="0.1"
                  aria-label={`Prix ${c.libelle}`}
                  className="champ mt-0.5 w-24 px-2 py-0.5 text-lg font-semibold tabular"
                  defaultValue={(c.cents / 100).toFixed(2)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    c.changer(Math.max(0, Math.round(Number(e.target.value.replace(",", ".")) * 100)) || 0);
                    setEdition(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setEdition(null);
                  }}
                />
              ) : (
                <span className="block text-lg font-semibold tabular">{c.cle === "pote" && !c.cents ? "non posé" : euros(c.cents)}</span>
              )}
            </button>
            {!t.herite && c.retirer && (
              <button
                type="button"
                onClick={c.retirer}
                aria-label={`Retirer le palier ${c.libelle}`}
                title="Retirer ce palier"
                className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border border-line bg-surface text-sm leading-none text-ink-2 shadow-sm hover:border-crit-ink hover:text-crit-ink"
              >
                ×
              </button>
            )}
          </li>
        ))}
        {!t.herite && g.paliers.length < 10 && (
          <li>
            <button
              type="button"
              onClick={ajouter}
              className="flex h-full min-h-[3.75rem] min-w-[7.5rem] items-center justify-center rounded-lg border border-dashed border-line px-3 py-2 text-sm text-ink-2 hover:border-accent hover:text-accent"
            >
              + Palier
            </button>
          </li>
        )}
      </ul>
      {erreurs.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-crit-ink">
          {erreurs.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {t.herite ? (
        <p className="mt-3 text-sm text-ink-2">
          Hérités d&apos;{enseigne}, qui {tarifsLieu.origine === "LIEU" ? "a ses tarifs propres" : "hérite du parc"}.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-semibold text-accent">Tarifs propres à cet événement : cliquer un prix pour le modifier, × pour retirer un palier.</span>
            <button type="button" className="text-ink-2 hover:text-ink hover:underline" aria-expanded={complet} onClick={() => setComplet(!complet)}>
              {complet ? "Fermer" : "Quantités des paliers et mise en avant…"}
            </button>
          </p>
          {complet && <EditeurGrille valeur={t} onChange={(x) => majGrille(x)} nom="evenement" />}
        </div>
      )}
    </div>
  );
}

/**
 * Message du mail en texte riche, comme les mails RGPD des Paramètres (MailsRgpd) : gras, italique, souligné, liste,
 * et la variable {{lieu}}. Enregistré en HTML, nettoyé par l'API (seules ces balises sont gardées).
 */
function MessageRiche({ valeur, onChange }: { valeur: string | null; onChange: (v: string | null) => void }) {
  const editeur = useRef<HTMLDivElement>(null);
  // Le texte n'est réécrit dans l'éditeur que s'il vient d'ailleurs (fiche chargée, annulation) : pas pendant la frappe
  useEffect(() => {
    if (editeur.current && editeur.current.innerHTML !== (valeur ?? "")) editeur.current.innerHTML = valeur ?? "";
  }, [valeur]);
  const lire = () => {
    const e = editeur.current;
    // Éditeur vidé : il reste souvent un retour à la ligne
    onChange(e && e.textContent?.trim() ? e.innerHTML : null);
  };
  // execCommand : déprécié mais partout disponible, suffisant pour la mise en forme et l'insertion au curseur
  const commande = (c: string, v?: string) => {
    editeur.current?.focus();
    document.execCommand(c, false, v);
    lire();
  };
  return (
    <div className="text-sm">
      <span className="text-ink-2">Message</span>
      <div className="mb-1.5 mt-1 flex flex-wrap items-center gap-1" role="toolbar" aria-label="Mise en forme du message du mail">
        {[
          ["bold", "G", "Gras", "font-bold"],
          ["italic", "I", "Italique", "italic"],
          ["underline", "S", "Souligné", "underline"],
          ["insertUnorderedList", "•", "Liste", ""],
        ].map(([c, l, aide, cls]) => (
          // onMouseDown : garder la sélection dans l'éditeur
          <button key={c} type="button" title={aide} aria-label={aide} className={`bouton-second !px-2.5 !py-0.5 ${cls}`} onMouseDown={(e) => { e.preventDefault(); commande(c); }}>
            {l}
          </button>
        ))}
        <button
          type="button"
          title="Insère le nom du lieu à l'endroit du curseur"
          className="ml-2 rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-xs hover:border-accent"
          onMouseDown={(e) => { e.preventDefault(); commande("insertText", "{{lieu}}"); }}
        >
          {"{{lieu}}"}
        </button>
      </div>
      <div
        ref={editeur}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        aria-label="Message du mail"
        className="champ texte-riche min-h-28 bg-surface"
        onInput={lire}
      />
      <p className="mt-1 text-xs text-ink-muted">
        <code>{"{{lieu}}"}</code> : le nom du lieu, dans le sujet comme dans le message.
      </p>
    </div>
  );
}

/** Bloc « 5 · À la borne » : codes promo, photo d'appel, envoi de la photo par e-mail. */
export function ALaBorne({ t, maj }: { t: Tarifs; maj: Maj }) {
  // Absent tant que l'API n'a pas ce réglage (front déployé avant elle) : envoi coupé
  const m: Tarifs["envoiMail"] = t.envoiMail ?? { actif: false, moment: "apres", sujet: null, message: null };
  const majMail = (p: Partial<Tarifs["envoiMail"]>) => maj({ envoiMail: { ...m, ...p } });
  return (
    <div>
      <Ligne
        libelle="Codes promo"
        valeur={t.codesPromo ? "acceptés sur l'écran d'offre" : <span className="font-normal text-ink-2">refusés</span>}
        action={<Interrupteur actif={t.codesPromo} onChange={(v) => maj({ codesPromo: v })} libelle="Accepter les codes promo" />}
      />
      <Ligne
        libelle="Photo d'appel"
        valeur={
          t.photoAppel.actif ? (
            <label className="flex flex-wrap items-center gap-2">
              après
              <input
                type="number"
                min={10}
                max={3600}
                className="champ w-20 px-2 py-1 tabular"
                value={t.photoAppel.inactiviteSec}
                onChange={(e) => maj({ photoAppel: { ...t.photoAppel, inactiviteSec: Number(e.target.value) } })}
              />
              secondes sans activité
            </label>
          ) : (
            <span className="font-normal text-ink-2">coupée</span>
          )
        }
        action={<Interrupteur actif={t.photoAppel.actif} onChange={(v) => maj({ photoAppel: { ...t.photoAppel, actif: v } })} libelle="Photo d'appel" />}
      />
      <Ligne
        libelle="Envoi par e-mail"
        valeur={
          m.actif ? (
            <span className="flex flex-wrap items-center gap-2">
              adresse demandée
              <Segments<"avant" | "apres">
                libelle="Moment où la borne demande l'adresse e-mail"
                valeur={m.moment}
                onChange={(v) => majMail({ moment: v })}
                choix={[
                  { cle: "avant", libelle: "Avant le paiement" },
                  { cle: "apres", libelle: "Après le paiement" },
                ]}
              />
            </span>
          ) : (
            <span className="font-normal text-ink-2">non proposé</span>
          )
        }
        action={<Interrupteur actif={m.actif} onChange={(v) => majMail({ actif: v })} libelle="Proposer l'envoi de la photo par e-mail" />}
        detail={
          m.actif && (
            <div className="space-y-3 rounded-xl bg-surface-2 p-4">
              <p className="text-sm font-semibold">Contenu du mail</p>
              <label className="block text-sm">
                <span className="text-ink-2">Sujet</span>
                <input
                  className="champ mt-1 w-full px-2 py-1"
                  maxLength={150}
                  placeholder="Ta photo de {{lieu}} est là"
                  value={m.sujet ?? ""}
                  onChange={(e) => majMail({ sujet: e.target.value || null })}
                />
              </label>
              <MessageRiche valeur={m.message} onChange={(v) => majMail({ message: v })} />
              <p className="text-xs text-ink-muted">
                Laissés vides : le sujet et le texte habituels. Le message s&apos;affiche en haut du mail ; la photo, le lien de la page souvenir et le
                reste du mail ne changent pas. Ce texte vaut pour tous les mails de livraison de l&apos;événement, y compris ceux demandés depuis la
                page souvenir.
              </p>
            </div>
          )
        }
      />
    </div>
  );
}

const GAGNANTS: { cle: Exclude<LotJeu, "none">; nom: string; couleur: string }[] = [
  { cle: "free", nom: "Photo offerte", couleur: "bg-accent" },
  { cle: "pct50", nom: "−50 % sur la prochaine", couleur: "bg-violet-400" },
  { cle: "pct30", nom: "−30 % sur la prochaine", couleur: "bg-violet-200" },
];

/** Bloc « 6 · Page souvenir (web) » : carte à gratter (répartition sur 100 cartes), réimpression. */
export function PageSouvenir({ t, maj }: { t: Tarifs; maj: Maj }) {
  const jeu = t.jeu;
  const majJeu = (p: Partial<Tarifs["jeu"]>) => maj({ jeu: { ...jeu, ...p } });
  // On raisonne sur 100 cartes grattées ; les anciens poids relatifs sont ramenés à 100 à l'affichage
  const total = Object.values(jeu.lots).reduce((s, v) => s + v, 0) || 100;
  const sur100 = (cle: LotJeu) => Math.round((jeu.lots[cle] / total) * 100);
  const gagnants = GAGNANTS.reduce((s, g) => s + sur100(g.cle), 0);
  const changer = (cle: Exclude<LotJeu, "none">, n: number) => {
    const lots = { free: sur100("free"), pct50: sur100("pct50"), pct30: sur100("pct30"), [cle]: Math.max(0, Math.min(100, n)) };
    const somme = lots.free + lots.pct50 + lots.pct30;
    if (somme > 100) return; // pas plus de 100 gagnantes sur 100 cartes
    majJeu({ lots: { ...lots, none: 100 - somme } });
  };
  return (
    <div>
      <Ligne
        fort
        detailPleineLargeur
        libelle="Carte à gratter"
        action={<Interrupteur actif={jeu.actif} onChange={(v) => maj({ jeu: { ...jeu, actif: v }, ...(v ? { codesPromo: true } : {}) })} libelle="Carte à gratter" />}
        detail={
          jeu.actif && (
            <div className="space-y-4 rounded-xl bg-surface-2 p-4">
              <p className="text-sm font-semibold">Sur 100 cartes grattées</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {GAGNANTS.map((g) => (
                  <label key={g.cle} className="flex items-center gap-3 rounded-lg bg-surface px-3 py-2 text-sm">
                    <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${g.couleur}`} />
                    <input className="champ w-16 px-2 py-1 text-center tabular" type="number" min={0} max={100} value={sur100(g.cle)} onChange={(e) => changer(g.cle, Number(e.target.value))} />
                    <span>{g.nom}</span>
                  </label>
                ))}
              </div>
              <div className="flex h-2 overflow-hidden rounded-full bg-surface" aria-hidden>
                {GAGNANTS.map((g) => <div key={g.cle} className={g.couleur} style={{ width: `${sur100(g.cle)}%` }} />)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span>
                  <strong>{gagnants}</strong> gagnante{gagnants > 1 ? "s" : ""} et <strong>{100 - gagnants}</strong> perdante{100 - gagnants > 1 ? "s" : ""} sur 100
                </span>
                <label className="flex items-center gap-2">
                  Au plus
                  <input className="champ w-20 px-2 py-1 text-center tabular" type="number" min={0} value={jeu.maxLotsParJour} onChange={(e) => majJeu({ maxLotsParJour: Math.max(0, Number(e.target.value)) })} />
                  gagnantes par jour
                </label>
              </div>
              <p className="text-xs text-ink-muted">
                Après l&apos;envoi des photos : un code promo unique pour la prochaine photo, valable 30 jours sur toutes les bornes partenaires. Active aussi les codes promo à la borne.
              </p>
            </div>
          )
        }
      />
      <Ligne
        libelle="Réimpression"
        valeur={<span className={t.reimpressionWeb ? "" : "font-normal text-ink-2"}>payée depuis le mobile · {t.reimpressionWeb ? "active" : "coupée"}</span>}
        action={<Interrupteur actif={t.reimpressionWeb} onChange={(v) => maj({ reimpressionWeb: v })} libelle="Réimpression payée depuis le mobile" />}
      />
    </div>
  );
}
