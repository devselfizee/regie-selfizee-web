// Les crochets que la Régie pose sur le dessin du canvas (`before:render`, `after:render` : place des étiquettes,
// taille des miniatures, largeur des zones de date, repères des zones de la borne) tournent à CHAQUE dessin. Une
// erreur dans l'un d'eux interromprait le dessin du canvas, et, si le dessin est demandé depuis React, la page
// entière (écran « This page couldn't load » de Next, retour du 09/12/2026). Chacun est donc entouré : son erreur est
// notée une fois dans la console, le dessin continue.

const signalees = new Set<string>();

export function sansCasser<A extends unknown[]>(nom: string, crochet: (...args: A) => void): (...args: A) => void {
  return (...args: A) => {
    try {
      crochet(...args);
    } catch (erreur) {
      if (signalees.has(nom)) return;
      signalees.add(nom);
      console.error(`Studio, crochet « ${nom} » :`, erreur);
    }
  };
}
