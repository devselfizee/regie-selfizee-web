// Largeur des zones de texte (demande du 23/12/2026). Un texte ajouté prenait 60 % de la page : la police réduite,
// la zone gardait sa largeur (un grand vide autour du texte, une sélection qui couvre l'écran), et la resserrer par
// un coin réduisait aussi le texte. Désormais la zone épouse son texte, et le suit quand on change la taille, la
// police ou le contenu.
//
// `_largeurAuto` (enregistré avec le cadre) :
//   - true   : la zone suit son texte ;
//   - false  : largeur choisie à la main (poignées latérales), ou texte arrivé à la largeur de la page pendant la
//              saisie : la zone ne bouge plus, le texte s'y replie ;
//   - absent : texte d'avant cette règle. Sur une ligne par paragraphe, sa largeur ne sert à rien : il suit son texte
//              à la première retouche. Replié, sa largeur fait sa mise en page : on n'y touche pas.
// Rien n'est changé à l'ouverture d'un cadre : seulement quand on retouche le texte.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Texte = any;

/** Un texte ordinaire du cadre : ni zone de la borne (zonesBorne règle les siennes), ni étiquette, ni texte d'un groupe. */
const estTexteLibre = (o: Texte): boolean =>
  o?.type === "textbox" && !o._zoneBorne && !o._isShootLabel && !o._isTextGuide && !o.group && typeof o.calcTextWidth === "function";

/** Le texte tient sur plus de lignes que ses retours à la ligne : la zone est trop étroite pour lui. */
const estReplie = (o: Texte): boolean => (o.textLines?.length ?? 0) > String(o.text ?? "").split(/\r?\n/).length;

/** La zone de ce texte suit-elle son contenu ? */
export function suitSonTexte(o: Texte): boolean {
  if (!estTexteLibre(o)) return false;
  if (typeof o._largeurAuto === "boolean") return o._largeurAuto;
  return !estReplie(o);
}

/**
 * Resserre (ou élargit) la zone autour de son texte, s'il la suit. Le texte ne bouge pas : la zone change depuis le
 * bord ou le centre où il est aligné. `largeurPage` (pendant la saisie) : arrivé à cette largeur, le texte se replie
 * et la zone devient fixe, au lieu de sortir de la page. Rend vrai si la zone a été ajustée.
 */
export function ajusterAuTexte(o: Texte, largeurPage?: number): boolean {
  try {
    if (!suitSonTexte(o)) return false;
    o._largeurAuto = true;
    const ancre = o.textAlign === "left" || o.textAlign === "right" ? o.textAlign : "center";
    const point = o.getPointByOrigin(ancre, "top");
    const avant = o.width ?? 0;
    // Zone élargie le temps de mesurer : trop étroite, elle coupe le texte en plusieurs lignes
    o.set({ width: 100000 });
    o.initDimensions();
    const mini = Math.max(20, Math.ceil(o.fontSize || 0));
    let largeur = Math.max(mini, Math.ceil(o.calcTextWidth()) + 2);
    // Un texte déjà plus large que la page le reste : seule la saisie qui l'allonge encore le replie
    const plafond = largeurPage ? Math.max(largeurPage / (o.scaleX || 1), avant) : 0;
    if (plafond && largeur > plafond) {
      largeur = plafond;
      o._largeurAuto = false;
    }
    o.set({ width: largeur });
    o.initDimensions();
    // Arrondis de mesure : la zone ne doit pas couper un texte qu'elle est censée épouser
    for (let i = 0; i < 4 && o._largeurAuto && estReplie(o); i++) {
      o.set({ width: o.width + 2 });
      o.initDimensions();
    }
    o.setPositionByOrigin(point, ancre, "top");
    o.setCoords();
    o.dirty = true;
    return true;
  } catch (erreur) {
    console.error("Studio, largeur d'un texte :", erreur);
    return false;
  }
}

/** Texte tout juste créé : sa zone suit son contenu dès le départ. */
export function suivreSonTexte(o: Texte) {
  o._largeurAuto = true;
  ajusterAuTexte(o);
}

/** Largeur réglée à la main (poignées latérales) : la zone ne suit plus son texte. */
export function garderLargeurChoisie(o: Texte) {
  if (estTexteLibre(o)) o._largeurAuto = false;
}

/**
 * Attend la police d'un texte avant de le mesurer : une police Google n'est téléchargée qu'à son premier emploi, et
 * mesurée trop tôt (avec la police de secours) la zone n'aurait pas la largeur du texte. 3 s au plus : sans réseau,
 * le texte est ajouté quand même.
 */
export async function attendrePolice(fabric: Texte, famille: string, graisse: string | number, taille: number) {
  try {
    const polices = (document as Texte).fonts;
    if (!polices?.load) return;
    const charge: unknown[] = await Promise.race([
      polices.load(`${graisse} ${Math.round(taille)}px "${famille}"`),
      new Promise<unknown[]>((fini) => setTimeout(() => fini([]), 3000)),
    ]);
    // Les largeurs de lettres déjà mesurées avec la police de secours ne valent plus
    if (charge?.length) fabric.cache?.clearFontCache?.(famille);
  } catch {
    /* police indisponible : mesure avec celle de secours */
  }
}
