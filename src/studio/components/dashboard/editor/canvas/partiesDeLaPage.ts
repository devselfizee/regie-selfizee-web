import type { Decoupe } from "@/studio/lib/gabarits";

/** Rectangle du canvas, en pixels de l'éditeur (marge perdue comprise). */
export interface Partie {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/**
 * Les parties de la page que délimitent les traits de découpe du format : la bandelette + carte souvenir est coupée
 * au milieu par la borne, la bande d'un côté, la carte de l'autre. Sans découpe : la page entière.
 *
 * « Centrer » se fait dans la partie où se trouve l'élément (demande du 21/12/2026) : au milieu de la page d'une
 * bandelette, un logo serait à cheval sur le trait de découpe.
 */
export function partiesDeLaPage(decoupes: Decoupe[] | undefined, BLEED_PX: number, largeur: number, hauteur: number): Partie[] {
  const bornes = (axe: "x" | "y", taille: number) => {
    const coupes = (decoupes ?? []).filter((d) => d.axe === axe && d.pos > 0 && d.pos < 100).map((d) => d.pos);
    return [...new Set([0, ...coupes, 100])].sort((a, b) => a - b).map((p) => BLEED_PX + (taille * p) / 100);
  };
  const xs = bornes("x", largeur);
  const ys = bornes("y", hauteur);
  const liste: Partie[] = [];
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) liste.push({ x1: xs[i], x2: xs[i + 1], y1: ys[j], y2: ys[j + 1] });
  return liste;
}

/** La partie qui contient ce point ; hors de la page, la plus proche. */
export function partieDuPoint(parties: Partie[], x: number, y: number): Partie {
  const ecart = (v: number, min: number, max: number) => (v < min ? min - v : v > max ? v - max : 0);
  return parties.reduce((mieux, p) => (ecart(x, p.x1, p.x2) + ecart(y, p.y1, p.y2) < ecart(x, mieux.x1, mieux.x2) + ecart(y, mieux.y1, mieux.y2) ? p : mieux));
}
