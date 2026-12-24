"use client";

import { useRef, type TouchEvent } from "react";

// Passer d'un élément à l'autre dans une fenêtre (fiche d'un média, photo Booth, récap d'une commande) : flèches fixes
// à mi-hauteur de l'écran et glissement du doigt. Retour du 11/12 : sur téléphone, il fallait faire défiler la fenêtre
// jusqu'aux boutons « Suivante » ; « l'idéal c'est le swipe, sinon les flèches à droite et à gauche à mi-hauteur ».

/** Largeur d'une fenêtre `large` de Modale (expression CSS), pour placer les flèches */
export const LARGEUR_MODALE_LARGE = "min(46rem, 100vw - 2rem)";

/**
 * Flèche ronde à l'extérieur de la fenêtre, sur le fond, à mi-hauteur de l'écran. En position fixe, elle n'est pas
 * coupée par le défilement de la fenêtre ; un clic dessus ne ferme pas la fenêtre (la cible n'est pas le <dialog>).
 * Elle se cale à 0,5rem du bord de la fenêtre, dont `largeur` est la largeur (expression CSS) ; sur téléphone, faute
 * de place, elle déborde sur le bord de la fenêtre.
 */
export function FlecheModale({ sens, onClick, largeur, libelle }: { sens: "precedent" | "suivant"; onClick: () => void; largeur: string; libelle: string }) {
  // 3rem de flèche + 0,5rem d'écart avec la fenêtre ; jamais à moins de 0,25rem du bord de l'écran
  const ecart = `max(0.25rem, calc((100% - (${largeur})) / 2 - 3.5rem))`;
  // Au repos : rond de la couleur de la fenêtre, chevron épais de la couleur de l'application, pour ne pas tirer l'œil
  // (retour du 24/12 : le rond plein était trop présent). Au survol, au clavier et au clic : rond plein de la couleur de
  // l'application, qui grossit (retour du 04/12 : « trop triste » sans couleur ni réaction). Pas de flèche cachée au
  // repos : un écran tactile n'a pas de survol.
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={libelle}
      title={libelle}
      style={sens === "precedent" ? { left: ecart } : { right: ecart }}
      className="fixed top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-accent shadow-lg ring-1 ring-line transition hover:scale-110 hover:bg-accent hover:text-accent-ink hover:shadow-xl hover:ring-4 hover:ring-white/25 focus-visible:bg-accent focus-visible:text-accent-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 active:bg-accent active:text-accent-ink sm:h-12 sm:w-12"
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d={sens === "precedent" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );
}

/** Glissement retenu : au moins 50 px, nettement plus horizontal que vertical, en moins de 0,8 s */
const DISTANCE_MIN_PX = 50;
const DUREE_MAX_MS = 800;

/** Un élément entre `el` et `limite` défile-t-il horizontalement (tableau large) ? Le glissement lui revient alors. */
function defileHorizontalement(el: HTMLElement | null, limite: HTMLElement) {
  for (let e = el; e && e !== limite; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

/**
 * Glissement horizontal du doigt sur le contenu d'une fenêtre : vers la gauche → suivant, vers la droite → précédent.
 * Le défilement vertical reste au navigateur. Ignoré sur une vidéo (barre de lecture), un champ de saisie, un élément
 * qui défile en largeur, et à deux doigts (zoom). À étaler sur l'élément qui enveloppe le contenu.
 */
export function useGlissement(precedent?: () => void, suivant?: () => void) {
  const depart = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const cible = e.target as HTMLElement;
      const ignore = e.touches.length !== 1 || !!cible.closest("video, input, select, textarea") || defileHorizontalement(cible, e.currentTarget);
      depart.current = ignore ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const d = depart.current;
      depart.current = null;
      const fin = e.changedTouches[0];
      if (!d || !fin) return;
      const dx = fin.clientX - d.x;
      const dy = fin.clientY - d.y;
      if (Math.abs(dx) < DISTANCE_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy) || Date.now() - d.t > DUREE_MAX_MS) return;
      if (dx < 0) suivant?.();
      else precedent?.();
    },
    onTouchCancel: () => {
      depart.current = null;
    },
  };
}
