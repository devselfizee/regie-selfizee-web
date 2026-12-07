/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Gabarit, PhotoZone } from "@/studio/lib/gabarits";
import { renumeroterShoots, texteEtiquetteShoot } from "@/studio/components/dashboard/editor/canvas/canvasSetup";
import { getCheckerCanvas } from "@/studio/components/dashboard/editor/canvas/canvasUtils";
import { useEditorStore } from "@/studio/components/dashboard/editor/store/editorStore";
import { confirmerPhotos, informerPhotos } from "./dialoguePhotos";
import { sansCasser } from "./sansCasser";

// Règles de la Régie sur les zones photo (« shoots ») d'un cadre. Tout ce qui ajoute ou retire un shoot dans le
// studio passe par ici : le bouton « Ajouter un shoot », dupliquer, coller, Alt+glisser, supprimer, le panneau des
// calques, la pose d'un modèle du catalogue.
//
// 1. Quatre photos au plus (PHOTOS_MAX) : la borne ne prend pas plus de 4 poses.
//
// 2. Sur un gabarit à miniatures (« Bandelette + carte souvenir » : `copieDe` dans ses zones), une photo de la bande
//    et sa miniature sur la carte vont ensemble. La miniature (`_shootCopie`) porte le numéro de sa photo
//    (`_shootIndex`) : c'est leur seul lien, la borne y imprime la même photo.
//      - ajouter une photo ajoute sa miniature, ajouter une miniature (la dupliquer) ajoute sa photo ;
//      - supprimer l'une supprime l'autre ;
//      - l'utilisateur en est prévenu par une confirmation.
//    Avant le 03/12/2026 rien ne tenait ce lien : dupliquer une photo en faisait une cinquième sans miniature,
//    supprimer puis rajouter des photos laissait des miniatures « #– » sans photo.
//
// 3. Une miniature a les proportions de sa photo. La borne y imprime la même prise de vue : dans une miniature plus
//    large ou plus haute, elle en coupe une partie (bande couchée du 04/12/2026 : photo presque carrée, miniature
//    allongée, têtes en bas de case et mentons coupés). Le studio le signale et propose de les ajuster.
//    Redimensionner une photo redimensionne sa miniature d'autant (suivreTailleDesMiniatures) : elles gardent les
//    mêmes proportions sans qu'on ait à y penser.
//
// 4. Sur la bande couchée, les miniatures sont la bande en petit (décision du 07/12/2026) : couchées comme leurs
//    photos (`_rotationPhoto`, la borne les tourne aussi) et rangées comme elles sur la page. Le gabarit le dit par
//    la `rotation` de ses emplacements de miniatures. Un cadre d'avant, aux miniatures droites, les voit couchées
//    et rangées dès son ouverture (coucherMiniaturesALOuverture) : le format décide, pas un clic ; leur numéro est
//    alors écrit couché lui aussi. Leurs proportions restent proposées par le lien « Ajuster les miniatures ».
//
// Le gabarit courant est posé par l'éditeur (definirGabaritDuStudio), comme la restriction du kit
// (lib/restrictionStudio.ts).

/** Nombre de photos (poses) d'un cadre, au plus. */
export const PHOTOS_MAX = 4;

let gabaritCourant: Gabarit | null = null;

export function definirGabaritDuStudio(g: Gabarit | null) {
  gabaritCourant = g;
}

/** Emplacements du gabarit : ceux des miniatures (`copie`), ou ceux des photos. */
const emplacements = (copie: boolean): PhotoZone[] => (gabaritCourant?.photoZones ?? []).filter((z) => !!z.copieDe === copie);

/** Le gabarit courant a-t-il des miniatures (une copie de chaque photo sur la carte souvenir) ? */
export const aDesMiniatures = () => emplacements(true).length > 0;

/** Sur le gabarit courant, les miniatures sont-elles tournées comme leurs photos (bande couchée) ? */
const miniaturesCommeLesPhotos = () => emplacements(true).some((z) => !!z.rotation);

const zones = (canvas: any): any[] => canvas.getObjects().filter((o: any) => o._isShootZone);
const estUneZone = (o: any) => !!o?._isShootZone;
/** Les photos du cadre : ses zones, miniatures à part. */
export const photos = (canvas: any): any[] => zones(canvas).filter((z) => !z._shootCopie);
const miniatures = (canvas: any): any[] => zones(canvas).filter((z) => z._shootCopie);

// ── État des paires ──

/** Miniatures qui ont bien leur photo (la première de chaque numéro), et les autres. */
function trierMiniatures(canvas: any) {
  const numeros = new Set(photos(canvas).map((p) => p._shootIndex));
  const prises = new Set<number>();
  const liees: any[] = [];
  const libres: any[] = [];
  for (const m of miniatures(canvas)) {
    if (m._shootIndex && numeros.has(m._shootIndex) && !prises.has(m._shootIndex)) {
      prises.add(m._shootIndex);
      liees.push(m);
    } else libres.push(m);
  }
  const sansMiniature = photos(canvas).filter((p) => !prises.has(p._shootIndex));
  return { liees, libres, sansMiniature };
}

/** Numéro de la prochaine photo. */
const prochainNumero = (canvas: any) => Math.max(0, ...photos(canvas).map((p) => p._shootIndex || 0)) + 1;

/** Ordre de lecture de la carte : de haut en bas, puis de gauche à droite. */
function parPosition(a: any, b: any) {
  const pa = boite(a);
  const pb = boite(b);
  return Math.abs(pa.cy - pb.cy) > 4 ? pa.cy - pb.cy : pa.cx - pb.cx;
}

/** Nombre de photos sans miniature et de miniatures sans photo (0 : tout va par paire, ou gabarit sans miniatures). */
export function pairesAReparer(canvas: any): number {
  if (!aDesMiniatures()) return 0;
  const { libres, sansMiniature } = trierMiniatures(canvas);
  return libres.length + sansMiniature.length;
}

// ── Création d'une zone ──

function boite(o: any) {
  const b = o.getBoundingRect();
  return { cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
}

/** Un emplacement du gabarit (en % de la page) en coordonnées du canvas. */
function rectangle(z: PhotoZone) {
  const { canvasWidth, canvasHeight, BLEED_PX } = useEditorStore.getState();
  return { left: BLEED_PX + (z.x / 100) * canvasWidth, top: BLEED_PX + (z.y / 100) * canvasHeight, width: (z.w / 100) * canvasWidth, height: (z.h / 100) * canvasHeight };
}

/**
 * Où poser une nouvelle zone : le premier emplacement du gabarit que rien n'occupe (aucune zone du même genre n'a son
 * centre dedans). S'ils sont tous pris, le dernier, décalé pour ne pas recouvrir exactement la zone qui s'y trouve.
 */
function emplacementLibre(canvas: any, copie: boolean) {
  const prevus = emplacements(copie);
  if (!prevus.length) return null;
  const centres = zones(canvas).filter((z) => !!z._shootCopie === copie).map(boite);
  const libre = prevus.find((z) => {
    const r = rectangle(z);
    return !centres.some((c) => c.cx >= r.left && c.cx <= r.left + r.width && c.cy >= r.top && c.cy <= r.top + r.height);
  });
  if (libre) return { zone: libre, ...rectangle(libre) };
  const dernier = prevus[prevus.length - 1];
  const r = rectangle(dernier);
  return { zone: dernier, ...r, left: r.left + 20, top: r.top + 20 };
}

/** Pose une zone photo libre de ses mouvements (comme « Ajouter un shoot »), à un emplacement du gabarit. */
function creerZone(canvas: any, fabric: any, copie: boolean, numero: number) {
  const place = emplacementLibre(canvas, copie);
  if (!place) return null;
  const rect = new fabric.Rect({
    left: place.left, top: place.top, width: place.width, height: place.height,
    originX: "left", originY: "top",
    fill: new fabric.Pattern({ source: getCheckerCanvas(), repeat: "repeat" }),
    stroke: "", strokeWidth: 0, strokeUniform: true, rx: 0, ry: 0,
    selectable: true, evented: true, padding: 0,
    lockMovementX: false, lockMovementY: false, lockScalingX: false, lockScalingY: false, lockRotation: false,
    hasControls: true, hoverCursor: "move", objectCaching: false, noScaleCache: true,
  });
  rect._isShootZone = true;
  rect._shootBorderRadius = 0;
  rect._shootLocked = false;
  rect._shootIndex = numero;
  if (copie) rect._shootCopie = true;
  // Photo tournée dans sa zone (bande couchée) : comme les autres photos du gabarit
  if (place.zone.rotation) rect._rotationPhoto = place.zone.rotation;
  canvas.add(rect);
  return rect;
}

function retirerZone(canvas: any, z: any) {
  if (z._shootLabel) canvas.remove(z._shootLabel);
  z._shootLabel = null;
  canvas.remove(z);
}

/**
 * Chaque zone a son étiquette (« #1 », « #2 ↻ photo couchée »…) dès qu'il y en a plusieurs, au numéro de sa zone.
 * Sa place et son sens (couchée comme la photo) sont tenus par suivreEtiquettesDesZones avant chaque dessin.
 * Ne renumérote rien : les numéros des photos sont ceux du cadre (l'ordre des poses à la borne).
 */
export function assurerEtiquettes(canvas: any, fabric: any) {
  const toutes = zones(canvas);
  const presents = new Set(canvas.getObjects());
  if (toutes.length > 1) {
    for (const z of toutes) {
      if (z._shootLabel && presents.has(z._shootLabel)) continue;
      const etiquette = new fabric.FabricText("#", {
        left: (z.left || 0) + 8, top: (z.top || 0) + 6, originX: "left", originY: "top",
        fontSize: 16, fontFamily: "sans-serif", fontWeight: "bold", fill: "#4f46e5", selectable: false, evented: false,
      });
      etiquette._isShootLabel = true;
      etiquette._shootZone = z;
      z._shootLabel = etiquette;
      canvas.add(etiquette);
    }
  }
  for (const z of toutes) z._shootLabel?.set({ text: texteEtiquetteShoot(z) });
}

// ── Paires photo / miniature ──

/**
 * Remet chaque photo avec sa miniature (gabarit à miniatures seulement). Les numéros des photos ne changent pas.
 *  1. Des photos sans miniature ET des miniatures sans photo : le lien est cassé (cadre d'avant le 03/12/2026). Les
 *     miniatures sont redonnées aux photos dans l'ordre de la carte : la plus haute à la photo n°1, etc. Sur la
 *     bande couchée, où la photo n°1 est en bas : la plus haute à la photo la plus haute (la bande en petit).
 *  2. Une photo encore sans miniature : sa miniature est créée, à sa place du gabarit.
 *  3. Une miniature encore sans photo : `orphelines` dit quoi en faire. « creerPhoto » : on vient de l'ajouter
 *     (miniature dupliquée ou collée), sa photo est créée sur la bande, dans la limite de PHOTOS_MAX.
 *     « retirer » : sa photo n'existe plus (suppression, modèle du catalogue à moins de photos), elle part aussi.
 */
export function completerPaires(canvas: any, fabric: any, orphelines: "creerPhoto" | "retirer") {
  if (!aDesMiniatures()) return;
  // Photos sans numéro ou au même numéro (modèle du catalogue, copie) : pas de numérotation à garder, on la refait
  const numerosPhotos = photos(canvas).map((p) => p._shootIndex);
  if (numerosPhotos.some((n) => !n) || new Set(numerosPhotos).size !== numerosPhotos.length) renumeroterShoots(zones(canvas));
  let { libres, sansMiniature } = trierMiniatures(canvas);

  if (libres.length && sansMiniature.length) {
    const numeros = miniaturesCommeLesPhotos()
      ? photos(canvas).sort(parPosition).map((p) => p._shootIndex)
      : photos(canvas).map((p) => p._shootIndex).sort((a, b) => a - b);
    const toutes = miniatures(canvas).sort(parPosition);
    toutes.forEach((m, i) => { m._shootIndex = numeros[i] ?? 0; });
    ({ libres, sansMiniature } = trierMiniatures(canvas));
  }
  for (const photo of sansMiniature) creerZone(canvas, fabric, true, photo._shootIndex);
  for (const miniature of libres) {
    const numero = prochainNumero(canvas);
    const photo = orphelines === "creerPhoto" && photos(canvas).length < PHOTOS_MAX ? creerZone(canvas, fabric, false, numero) : null;
    if (photo) miniature._shootIndex = numero;
    else retirerZone(canvas, miniature);
  }
  assurerEtiquettes(canvas, fabric);
}

/** Les zones à supprimer avec celles qu'on supprime : la miniature d'une photo, la photo d'une miniature. */
export function avecLeurPaire(canvas: any, objets: any[]): any[] {
  if (!aDesMiniatures()) return objets;
  const numeros = new Set(objets.filter((o) => estUneZone(o) && o._shootIndex).map((o) => o._shootIndex));
  if (!numeros.size) return objets;
  return [...objets, ...zones(canvas).filter((z) => numeros.has(z._shootIndex) && !objets.includes(z))];
}

// ── Ce que les gestes du studio appellent ──

/**
 * Combien de photos un ajout (copie, collage) apporte : les photos copiées, ou les miniatures si elles sont plus
 * nombreuses (chacune amène sa photo ; une photo copiée avec sa miniature ne fait qu'une paire).
 */
export function photosAjouteesPar(objets: any[]): number {
  const z = objets.filter(estUneZone);
  if (!aDesMiniatures()) return z.length;
  return Math.max(z.filter((o) => !o._shootCopie).length, z.filter((o) => o._shootCopie).length);
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/**
 * À appeler AVANT d'ajouter `n` photos. Refuse au-delà de PHOTOS_MAX (avec un message), et sur un gabarit à
 * miniatures demande confirmation en expliquant que la photo et sa miniature vont ensemble. `false` : ne rien faire.
 */
export async function autoriserAjout(canvas: any, n: number): Promise<boolean> {
  if (n <= 0) return true;
  const actuelles = photos(canvas).length;
  if (actuelles + n > PHOTOS_MAX) {
    await informerPhotos({
      titre: `${PHOTOS_MAX} photos au maximum`,
      texte:
        actuelles >= PHOTOS_MAX
          ? `Ce cadre a déjà ${pluriel(actuelles, "photo")}. La borne n'en prend pas plus de ${PHOTOS_MAX} : supprimez-en une avant d'en ajouter une autre.`
          : `Ce cadre a ${pluriel(actuelles, "photo")} et vous en ajoutez ${n}. La borne n'en prend pas plus de ${PHOTOS_MAX}.`,
    });
    return false;
  }
  if (!aDesMiniatures()) return true;
  return confirmerPhotos({
    titre: n > 1 ? `Ajouter ${n} photos et leurs miniatures ?` : "Ajouter une photo et sa miniature ?",
    texte:
      "Sur ce format, chaque photo de la bande a sa miniature sur la carte souvenir, et inversement. " +
      (n > 1 ? "Les photos et leurs miniatures seront ajoutées ensemble." : "La photo et sa miniature seront ajoutées ensemble.") +
      " Vous pourrez ensuite les déplacer et les redimensionner.",
    bouton: "Ajouter",
  });
}

/**
 * À appeler APRÈS avoir ajouté des zones photo par copie (dupliquer, coller, Alt+glisser) : les copies portent le
 * numéro de leur modèle, on renumérote donc (les photos dans l'ordre du canvas, les miniatures suivent), puis les
 * paires sont complétées (gabarit à miniatures) et les étiquettes remises.
 */
export async function apresAjoutDePhotos(canvas: any) {
  const fabric = await import("fabric");
  renumeroterShoots(zones(canvas));
  if (aDesMiniatures()) completerPaires(canvas, fabric, "creerPhoto");
  else assurerEtiquettes(canvas, fabric);
  canvas.requestRenderAll();
}

/**
 * « Ajouter un shoot » sur un gabarit à miniatures : la photo va au premier emplacement libre de la bande, sa
 * miniature à celui de la carte (et non au milieu de la page, à cheval sur la découpe).
 */
export async function ajouterPhotoAuGabarit(canvas: any) {
  const fabric = await import("fabric");
  const photo = creerZone(canvas, fabric, false, prochainNumero(canvas));
  completerPaires(canvas, fabric, "retirer");
  if (photo) canvas.setActiveObject(photo);
  canvas.requestRenderAll();
}

/**
 * À appeler AVANT de supprimer `objets`. Sur un gabarit à miniatures, s'il y a des zones photo dedans, demande
 * confirmation et rend la liste complétée de leurs paires ; `null` si l'utilisateur renonce. Ailleurs, rend `objets`.
 */
export async function autoriserSuppression(canvas: any, objets: any[]): Promise<any[] | null> {
  const tous = avecLeurPaire(canvas, objets);
  const ajoutees = tous.length - objets.length;
  if (!aDesMiniatures() || !tous.some((o) => estUneZone(o) && o._shootIndex)) return objets;
  const n = new Set(tous.filter((o) => estUneZone(o) && o._shootIndex).map((o) => o._shootIndex)).size;
  const ok = await confirmerPhotos({
    titre: n > 1 ? `Supprimer ${n} photos et leurs miniatures ?` : "Supprimer la photo et sa miniature ?",
    texte:
      "Sur ce format, une photo de la bande et sa miniature sur la carte souvenir vont ensemble : " +
      (ajoutees > 0 ? "supprimer l'une supprime l'autre." : "elles seront supprimées ensemble.") +
      " Les autres photos seront renumérotées.",
    bouton: "Supprimer",
    danger: true,
  });
  return ok ? tous : null;
}

// ── Proportions des miniatures ──

/** Écart toléré entre les proportions d'une miniature et celles de sa photo (bande droite du kit : 0,4 %). */
const ECART_PROPORTIONS = 0.03;

const estCouchee = (rotation: any) => rotation === 90 || rotation === 270;

/** Largeur / hauteur de la photo telle qu'elle se lit : couchée d'un quart de tour, les côtés de sa zone s'inversent. */
function proportions(z: any, rotation: any = z._rotationPhoto): number {
  const l = (z.width || 0) * (z.scaleX || 1);
  const h = (z.height || 0) * (z.scaleY || 1);
  if (!l || !h) return 0;
  return estCouchee(rotation) ? h / l : l / h;
}

/**
 * Les miniatures à ajuster, chacune avec ce qu'elle doit prendre : les proportions de sa photo (`voulues`) et, sur un
 * gabarit aux miniatures couchées, le quart de tour de sa photo (`rotation` ; ailleurs, le sien).
 */
function miniaturesDeformees(canvas: any): { miniature: any; voulues: number; rotation: number }[] {
  if (!aDesMiniatures()) return [];
  const commeLesPhotos = miniaturesCommeLesPhotos();
  const parNumero = new Map<number, any>(photos(canvas).map((p) => [p._shootIndex, p]));
  return trierMiniatures(canvas).liees.flatMap((miniature) => {
    const photo = parNumero.get(miniature._shootIndex);
    const rotation = (commeLesPhotos ? photo._rotationPhoto : miniature._rotationPhoto) || 0;
    const voulues = proportions(photo);
    const actuelles = proportions(miniature, rotation);
    const deformee = !!voulues && !!actuelles && Math.abs(actuelles / voulues - 1) > ECART_PROPORTIONS;
    return deformee || rotation !== (miniature._rotationPhoto || 0) ? [{ miniature, voulues, rotation }] : [];
  });
}

/** Nombre de miniatures dont la borne couperait la photo, ou qu'elle ne tournerait pas comme elle (0 : aucune). */
export const miniaturesAAjuster = (canvas: any): number => miniaturesDeformees(canvas).length;

/** Parmi elles, celles qui ne sont pas tournées comme leur photo (bande couchée : cadre d'avant le 07/12/2026). */
export const miniaturesACoucher = (canvas: any): number =>
  miniaturesDeformees(canvas).filter((d) => d.rotation !== (d.miniature._rotationPhoto || 0)).length;

/**
 * Range les miniatures comme les photos : la plus haute de la carte reprend la photo la plus haute de la bande, etc.
 * Sur la bande couchée, la photo n°1 est en bas de la page : sa miniature aussi, et la carte se lit comme la bande.
 * Seuls les numéros changent, rien ne bouge. Ne fait rien si une photo ou une miniature n'a pas sa paire.
 */
function rangerCommeLesPhotos(canvas: any) {
  const { liees, libres, sansMiniature } = trierMiniatures(canvas);
  if (libres.length || sansMiniature.length) return;
  const numeros = photos(canvas).sort(parPosition).map((p) => p._shootIndex);
  liees.sort(parPosition).forEach((m, i) => { m._shootIndex = numeros[i]; });
}

/**
 * Bande couchée : chaque miniature restée droite prend le quart de tour de sa photo (la borne la tournera), puis
 * les miniatures se rangent comme les photos. Rien ne bouge ni ne change de taille. Rend les miniatures tournées.
 */
function coucherMiniatures(canvas: any): any[] {
  const aTourner = miniaturesDeformees(canvas).filter((d) => d.rotation !== (d.miniature._rotationPhoto || 0));
  for (const { miniature: m, rotation } of aTourner) {
    if (rotation) m._rotationPhoto = rotation;
    else delete m._rotationPhoto;
  }
  if (aTourner.length) rangerCommeLesPhotos(canvas);
  return aTourner.map((d) => d.miniature);
}

/**
 * Sur la bande couchée, les copies sont couchées parce que le format l'est (retour du 08/12/2026 : les « #1 » à
 * « #4 » de droite doivent être couchés dès que le format est couché, sans rien avoir à cliquer). Un cadre d'avant,
 * aux miniatures droites, est donc mis d'accord au premier dessin où il est chargé : miniatures couchées et rangées
 * comme les photos, numéros écrits couchés (suivreEtiquettesDesZones). Une seule fois par canvas, avec une entrée
 * d'historique : le cadre est à enregistrer, et annuler rend les miniatures droites sans qu'elles se recouchent.
 */
export function coucherMiniaturesALOuverture(canvas: any) {
  let fait = false;
  canvas.on("before:render", sansCasser("miniatures couchées à l'ouverture", () => {
    if (fait || !miniaturesCommeLesPhotos()) return;
    const tournees = coucherMiniatures(canvas);
    if (!tournees.length) return;
    fait = true;
    // Après ce dessin : les étiquettes ont pu être placées avant, et l'historique ne s'écrit pas en plein dessin
    setTimeout(sansCasser("historique des miniatures couchées", () => {
      // Studio fermé entre-temps : plus rien à dessiner ni à noter
      if (canvas.disposed || canvas.destroyed) return;
      canvas.requestRenderAll();
      canvas.fire("object:modified", { target: tournees[0], _historyLabel: "Miniatures couchées comme les photos" });
    }), 0);
  }));
}

/**
 * Met chaque miniature d'accord avec sa photo (lien « Ajuster les miniatures aux photos », ou « Coucher les
 * miniatures comme les photos »).
 *  1. Bande couchée : une miniature restée droite prend le quart de tour de sa photo (la borne la tournera), et les
 *     miniatures se rangent comme les photos.
 *  2. Chacune prend les proportions de sa photo. Elle reste dans la place qu'elle occupe, centrée au même point :
 *     seul son côté en trop est réduit, rien ne déborde sur le reste de la carte.
 */
export function ajusterMiniatures(canvas: any) {
  const avant = miniaturesDeformees(canvas);
  const aTourner = coucherMiniatures(canvas);
  // Proportions revues après coup : tournée ou rangée ailleurs, une miniature n'a plus la même photo à suivre
  for (const { miniature: m, voulues } of miniaturesDeformees(canvas)) {
    const centre = m.getCenterPoint();
    const l = m.width * (m.scaleX || 1);
    const h = m.height * (m.scaleY || 1);
    // Proportions de la zone elle-même : inversées si la miniature est couchée
    const cible = estCouchee(m._rotationPhoto) ? 1 / voulues : voulues;
    if (l / h > cible) m.set({ scaleX: (h * cible) / m.width });
    else m.set({ scaleY: l / cible / m.height });
    m.setPositionByOrigin(centre, "center", "center");
    m.setCoords();
  }
  canvas.discardActiveObject();
  canvas.requestRenderAll();
  if (avant.length) {
    const _historyLabel = aTourner.length ? "Miniatures couchées comme les photos" : "Miniatures ajustées aux photos";
    canvas.fire("object:modified", { target: avant[0].miniature, _historyLabel });
  }
}

// ── La miniature suit la taille de sa photo ──

/** Taille d'une zone telle qu'elle se voit sur la page, même prise dans une sélection multiple qu'on étire. */
function tailleVue(z: any): { l: number; h: number } {
  const [a, b, c, d] = z.calcTransformMatrix();
  return { l: (z.width || 0) * Math.hypot(a, b), h: (z.height || 0) * Math.hypot(c, d) };
}

const couchee = (z: any) => estCouchee(z._rotationPhoto);
const aChange = (avant: { l: number; h: number }, apres: { l: number; h: number }) =>
  Math.abs(apres.l / avant.l - 1) > 0.001 || Math.abs(apres.h / avant.h - 1) > 0.001;

/**
 * Sur un gabarit à miniatures, redimensionner une photo redimensionne sa miniature dans les mêmes proportions, autour
 * de son centre (demande du 07/12/2026) : étirée de 20 % en hauteur, la photo a une miniature 20 % plus haute. Une
 * photo couchée d'un quart de tour a ses côtés inversés par rapport à sa miniature droite : la largeur de sa zone est
 * la hauteur de la photo.
 *
 * Tenu avant chaque dessin du canvas, comme la place des étiquettes : poignées, sélection multiple, champs de taille
 * du panneau, tout passe par là. La taille de chaque zone est retenue d'un dessin à l'autre ; une photo qui a changé
 * entraîne sa miniature, sauf si la miniature a changé elle aussi (étirées ensemble dans une sélection, cadre changé
 * de format) : elle a déjà sa nouvelle taille. Un objet neuf (cadre ouvert, annulation) est seulement retenu.
 */
export function suivreTailleDesMiniatures(canvas: any) {
  const retenues = new WeakMap<object, { l: number; h: number }>();
  canvas.on("before:render", sansCasser("taille des miniatures", () => {
    if (!aDesMiniatures()) return;
    const toutes = zones(canvas);
    const vues = new Map<any, { l: number; h: number }>(toutes.map((z) => [z, tailleVue(z)]));
    const change = (z: any) => {
      const avant = retenues.get(z);
      const apres = vues.get(z)!;
      return avant && avant.l && avant.h && apres.l && apres.h && aChange(avant, apres) ? { fl: apres.l / avant.l, fh: apres.h / avant.h } : null;
    };
    for (const photo of toutes.filter((z) => !z._shootCopie && z._shootIndex)) {
      const facteurs = change(photo);
      if (!facteurs) continue;
      for (const m of toutes.filter((z) => z._shootCopie && z._shootIndex === photo._shootIndex)) {
        if (change(m) || !retenues.has(m) || m.group) continue;
        const inverses = couchee(photo) !== couchee(m);
        const centre = m.getCenterPoint();
        m.set({ scaleX: (m.scaleX || 1) * (inverses ? facteurs.fh : facteurs.fl), scaleY: (m.scaleY || 1) * (inverses ? facteurs.fl : facteurs.fh) });
        m.setPositionByOrigin(centre, "center", "center");
        m.setCoords();
        vues.set(m, tailleVue(m));
      }
    }
    for (const [z, taille] of vues) retenues.set(z, taille);
  }));
}

/** Remet les miniatures manquantes et retire celles qui n'ont plus de photo (lien « Remettre les miniatures »). */
export async function reparerPaires(canvas: any) {
  const fabric = await import("fabric");
  completerPaires(canvas, fabric, "retirer");
  canvas.discardActiveObject();
  canvas.requestRenderAll();
  // Une entrée dans l'historique, même si la réparation n'a fait que redonner leurs numéros aux miniatures
  const premiere = photos(canvas)[0];
  if (premiere) canvas.fire("object:modified", { target: premiere, _historyLabel: "Miniatures remises" });
}
