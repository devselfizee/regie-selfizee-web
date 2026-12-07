"use client";

import { useEffect, useSyncExternalStore } from "react";

// Confirmation et message du studio sur les zones photo (regie/photosDuCadre.ts). Les gestes qui ajoutent ou
// suppriment un shoot partent de plusieurs endroits (barre du haut, clavier, panneau des calques…) : ils demandent
// ici, par une promesse, et un seul dialogue (<DialoguePhotos />, monté par l'éditeur) répond pour tous.

interface Demande {
  titre: string;
  texte: string;
  /** Libellé du bouton qui confirme ; absent : simple message, un seul bouton « Compris ». */
  bouton?: string;
  /** Bouton rouge (suppression). */
  danger?: boolean;
}

let courante: (Demande & { repondre: (ok: boolean) => void }) | null = null;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

function demander(d: Demande): Promise<boolean> {
  // Une demande en cours est abandonnée (réponse « non ») : jamais deux dialogues à la fois
  courante?.repondre(false);
  return new Promise<boolean>((resolve) => {
    courante = {
      ...d,
      repondre: (ok) => {
        courante = null;
        prevenir();
        resolve(ok);
      },
    };
    prevenir();
  });
}

/** Demande confirmation ; `true` si l'utilisateur confirme. */
export const confirmerPhotos = (d: Demande & { bouton: string }) => demander(d);
/** Affiche un message ; se résout quand il est fermé. */
export const informerPhotos = (d: Pick<Demande, "titre" | "texte">) => demander(d).then(() => undefined);

const sAbonner = (f: () => void) => {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
};

export function DialoguePhotos() {
  const demande = useSyncExternalStore(sAbonner, () => courante, () => null);

  useEffect(() => {
    if (!demande) return;
    // En capture : la touche ne doit pas atteindre les raccourcis du studio (Suppr, Ctrl+V…) pendant la question
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") demande.repondre(false);
      else if (e.key === "Enter") demande.repondre(!!demande.bouton);
      e.stopPropagation();
      if (e.key === "Escape" || e.key === "Enter") e.preventDefault();
    };
    window.addEventListener("keydown", touche, true);
    return () => window.removeEventListener("keydown", touche, true);
  }, [demande]);

  if (!demande) return null;
  const { titre, texte, bouton, danger, repondre } = demande;
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => repondre(false)}>
      <div role="dialog" aria-modal="true" aria-label={titre} className="w-[440px] max-w-[90vw] space-y-4 rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${danger ? "bg-red-100" : "bg-indigo-100"}`}>
            <svg className={`h-5 w-5 ${danger ? "text-red-600" : "text-[#4f46e5]"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-[#0d1216]">{titre}</h3>
        </div>
        <p className="text-sm leading-relaxed text-gray-600">{texte}</p>
        <div className="space-y-2">
          <button
            autoFocus
            onClick={() => repondre(!!bouton)}
            className={`w-full rounded-xl py-2.5 text-sm font-semibold text-white transition-colors ${danger ? "bg-red-600 hover:bg-red-700" : "bg-[#4f46e5] hover:bg-[#4338ca]"}`}
          >
            {bouton ?? "Compris"}
          </button>
          {bouton && (
            <button onClick={() => repondre(false)} className="w-full py-2 text-sm text-gray-500 transition-colors hover:text-gray-700">
              Annuler
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
