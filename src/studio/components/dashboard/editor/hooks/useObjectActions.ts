"use client";

import { useCallback, useRef, useState } from "react";
import { stabilizeBlobSrc, getCheckerCanvas } from "../canvas/canvasUtils";
import { CUSTOM_PROPS } from "../types";
import { renumeroterShoots } from "../canvas/canvasSetup";
import { partieDuPoint, partiesDeLaPage } from "../canvas/partiesDeLaPage";
import type { Decoupe } from "@/studio/lib/gabarits";
import { useEditorStore } from "../store/editorStore";
import { apresAjoutDePhotos, autoriserAjout, autoriserSuppression, avecLeurPaire, photosAjouteesPar } from "@/studio/regie/photosDuCadre";
import { ajusterAuTexte } from "@/studio/regie/largeurTexte";

/**
 * Copier un élément du studio remplace aussi le contenu du presse-papiers du système.
 *
 * Au collage (Ctrl+V, useKeyboardShortcuts), une image présente dans le presse-papiers du système passe avant
 * l'élément copié dans le studio : c'est ce qui permet de coller une capture d'écran ou une image venue d'ailleurs.
 * Mais le studio ne touchait pas au presse-papiers du système en copiant : une capture d'écran faite AVANT y restait,
 * et c'est elle qui était collée à la place de la zone photo qu'on venait de copier (retour du 03/12/2026).
 *
 * En y déposant un texte à chaque copie, la dernière chose copiée gagne toujours : l'élément du studio si on vient
 * de le copier, l'image si on l'a copiée après. Pour un texte, c'est son contenu (on peut le coller ailleurs).
 * Sans accès au presse-papiers (navigateur qui le refuse), rien ne change : l'ancienne règle reste.
 */
function annoncerCopieAuSysteme(obj: any) {
  const texte = typeof obj?.text === "string" && obj.text.trim() ? obj.text : "Élément copié dans le studio";
  try {
    void navigator.clipboard?.writeText?.(texte)?.catch(() => { /* refusé : l'ancienne règle reste */ });
  } catch { /* presse-papiers indisponible */ }
}


/* ═══════════════════════════════════════════════════════════════
   Object manipulation hook — delete, duplicate, copy/paste,
   lock, z-order, align, group/ungroup.
   ═══════════════════════════════════════════════════════════════ */

interface UseObjectActionsParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fabricRef: React.MutableRefObject<any>;
  canvasWidth: number;
  canvasHeight: number;
  BLEED_PX: number;
  /** Traits de découpe du format : « centrer » se fait dans la partie de la page où est l'élément */
  decoupes?: Decoupe[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selectedObj: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setSelectedObj: (v: any) => void;
  cleanupTools: () => void;
}

export function useObjectActions({
  fabricRef, canvasWidth, canvasHeight, BLEED_PX, decoupes,
  selectedObj, setSelectedObj, cleanupTools,
}: UseObjectActionsParams) {
  const [showShootDeleteAlert, setShowShootDeleteAlert] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clipboardRef = useRef<any>(null);
  // Paste offset: each successive paste shifts +10px; resets on new copy
  const pasteCountRef = useRef(0);
  // Style clipboard: stores visual properties to paste onto other objects
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const styleClipboardRef = useRef<Record<string, any> | null>(null);

  const deleteSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const { editingGroupObjsRef } = useEditorStore.getState();
    // During group editing, skip cleanupTools (would scatter remaining children).
    // Instead, delete the selected child and remove it from the editing refs.
    if (editingGroupObjsRef.current.length > 0) {
      const active = canvas.getActiveObjects();
      if (!active?.length) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      active.forEach((obj: any) => {
        canvas.remove(obj);
        editingGroupObjsRef.current = editingGroupObjsRef.current.filter((o: any) => o !== obj);
      });
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      setSelectedObj(null);
      return;
    }
    cleanupTools();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const selection: any[] = canvas.getActiveObjects();
    if (selection?.length) {
      // Régie (regie/photosDuCadre) : sur un gabarit à miniatures, une photo et sa miniature partent ensemble
      const prevus = avecLeurPaire(canvas, selection);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (prevus.some((o: any) => o._isShootZone)) {
        // Il doit rester au moins une photo (les miniatures n'en sont pas)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const photosRestantes = canvas.getObjects().filter((o: any) => o._isShootZone && !o._shootCopie && !prevus.includes(o));
        if (photosRestantes.length < 1) {
          setShowShootDeleteAlert(true);
          return;
        }
      }
      // La confirmation (gabarit à miniatures) rend la liste complétée ; ailleurs, la sélection telle quelle
      void autoriserSuppression(canvas, selection).then((active) => {
        if (!active) return;
        let shootDeleted = false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        active.forEach((obj: any) => {
          if (obj.selectable === false) return;
          if (obj._isShootZone) { shootDeleted = true; if (obj._shootLabel) canvas.remove(obj._shootLabel); }
          canvas.remove(obj);
        });
        // No need to recreate bg when bgImage is deleted — solidBg is always present underneath
        canvas.discardActiveObject();
        if (shootDeleted) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const remaining = canvas.getObjects().filter((o: any) => o._isShootZone);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          renumeroterShoots(remaining);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          canvas.getObjects().filter((o: any) => o._isShootLabel).forEach((lbl: any) => {
            if (!remaining.includes(lbl._shootZone)) canvas.remove(lbl);
          });
          if (remaining.length === 1 && remaining[0]._shootLabel) {
            canvas.remove(remaining[0]._shootLabel);
            remaining[0]._shootLabel = null;
          }
        }
        canvas.requestRenderAll();
        setSelectedObj(null);
      });
    }
  }, [fabricRef, cleanupTools, setSelectedObj]);

  const duplicateSelected = useCallback(async () => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    // Multi-selection: clone each child individually instead of cloning the
    // ActiveSelection as one object (which Fabric would re-add as an
    // ActiveSelection child on the canvas and corrupt the scene).
    const isMulti = selectedObj.type === "activeselection" || selectedObj.type === "activeSelection";
    // Régie (regie/photosDuCadre) : 4 photos au plus ; sur un gabarit à miniatures, photo et miniature vont ensemble
    const nouvellesPhotos = photosAjouteesPar(isMulti ? (selectedObj._objects as any[]) : [selectedObj]);
    if (!(await autoriserAjout(canvas, nouvellesPhotos))) return;
    if (isMulti && selectedObj._objects?.length) {
      const fabricMod = await import("fabric");
      const newChildren: any[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const orig of (selectedObj._objects as any[])) {
        stabilizeBlobSrc(orig);
        const clonedChild = await orig.clone();
        clonedChild.set({ left: (clonedChild.left || 0) + 20, top: (clonedChild.top || 0) + 20 });
        for (const k of Object.keys(orig)) {
          if (k.startsWith("_") && k !== "_shootLabel" && k !== "_objects") clonedChild[k] = orig[k];
        }
        clonedChild._shootLabel = null;
        canvas.add(clonedChild);
        newChildren.push(clonedChild);
      }
      if (newChildren.length > 0) {
        const sel = new fabricMod.ActiveSelection(newChildren, { canvas });
        canvas.setActiveObject(sel);
      }
      if (nouvellesPhotos) await apresAjoutDePhotos(canvas);
      canvas.requestRenderAll();
      return;
    }

    stabilizeBlobSrc(selectedObj);
    const cloned = await selectedObj.clone();
    cloned.set({ left: (cloned.left || 0) + 20, top: (cloned.top || 0) + 20 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const k of Object.keys(selectedObj as any)) { if (k.startsWith("_") && k !== "_shootLabel" && k !== "_objects") cloned[k] = (selectedObj as any)[k]; }
    cloned._shootLabel = null;
    if (cloned._isShootZone || cloned._shootIndex) {
      const fabricMod = await import("fabric");
      cloned._shootLocked = false; cloned._locked = false; cloned._ratioLocked = false;
      cloned.set({
        fill: new fabricMod.Pattern({ source: getCheckerCanvas(), repeat: "repeat" }),
        lockMovementX: false, lockMovementY: false, lockScalingX: false, lockScalingY: false,
        lockRotation: false, hasControls: true, selectable: true, evented: true, hoverCursor: "move",
        noScaleCache: true,
      });
    }
    canvas.add(cloned);
    if (cloned._isShootZone || cloned._shootIndex) {
      const fabric = await import("fabric");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allShoots = canvas.getObjects().filter((o: any) => o._isShootZone || o._shootIndex);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      renumeroterShoots(allShoots);
      if (allShoots.length > 1) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const shoot of allShoots) {
          if (!shoot._shootLabel) {
            const lbl = new fabric.FabricText(`#${shoot._shootIndex}`, {
              left: (shoot.left || 0) + 8, top: (shoot.top || 0) + 6,
              originX: "left", originY: "top", fontSize: 16, fontFamily: "sans-serif",
              fontWeight: "bold", fill: "#4f46e5", selectable: false, evented: false,
            });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (lbl as any)._isShootLabel = true; (lbl as any)._shootZone = shoot;
            shoot._shootLabel = lbl; canvas.add(lbl);
          }
        }
      }
    }
    if (nouvellesPhotos) await apresAjoutDePhotos(canvas);
    canvas.setActiveObject(cloned);
    canvas.requestRenderAll();
  }, [fabricRef, selectedObj]);

  const bringForward = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    canvas.bringObjectForward(selectedObj);
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: selectedObj });
  }, [fabricRef, selectedObj]);

  const sendBackward = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    canvas.sendObjectBackwards(selectedObj);
    // Ensure background objects stay behind everything.
    // Iterate in REVERSE and sendObjectToBack so the relative order of
    // bg objects themselves is preserved (a forward forEach + sendToBack
    // would flip them each call since each sendToBack pushes to index 0).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bgs = canvas.getObjects().filter((o: any) => o._isSolidBg || o._isDesignAreaBg);
    [...bgs].reverse().forEach((o: any) => canvas.sendObjectToBack(o));
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: selectedObj });
  }, [fabricRef, selectedObj]);

  const bringToFront = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    canvas.bringObjectToFront(selectedObj);
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: selectedObj });
  }, [fabricRef, selectedObj]);

  const sendToBack = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    canvas.sendObjectToBack(selectedObj);
    // Keep bg objects behind — reverse-iterate to preserve their order.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bgs = canvas.getObjects().filter((o: any) => o._isSolidBg || o._isDesignAreaBg);
    [...bgs].reverse().forEach((o: any) => canvas.sendObjectToBack(o));
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: selectedObj });
  }, [fabricRef, selectedObj]);

  const toggleLock = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const obj = canvas.getActiveObject();
    if (!obj) return;
    // Determine current lock state from the actual Fabric property (not _locked which may be undefined)
    const isCurrentlyLocked = !!obj.lockMovementX;
    const locked = !isCurrentlyLocked;
    obj._locked = locked;
    if (obj._isShootZone) obj._shootLocked = locked;
    obj.set({
      lockMovementX: locked, lockMovementY: locked,
      lockScalingX: locked, lockScalingY: locked,
      lockRotation: locked, hasControls: !locked,
      hoverCursor: locked ? "default" : "move",
    });
    obj.setCoords();
    canvas.discardActiveObject();
    canvas.setActiveObject(obj);
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: obj });
    setSelectedObj(obj);
    useEditorStore.getState().forceRender((n: number) => n + 1);
  }, [fabricRef, setSelectedObj]);

  const copyStyle = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const obj = canvas.getActiveObject();
    if (!obj) return;
    const style: Record<string, any> = {};
    // Visual properties common to all objects
    const keys = ["fill", "stroke", "strokeWidth", "opacity", "shadow",
                  "globalCompositeOperation", "paintFirst"];
    keys.forEach((k) => { if ((obj as any)[k] !== undefined) style[k] = (obj as any)[k]; });
    // Text-specific
    if (obj.type === "textbox" || obj.type === "i-text") {
      ["fontSize", "fontFamily", "fontWeight", "fontStyle", "underline",
       "linethrough", "lineHeight", "charSpacing", "textAlign"].forEach((k) => {
        if ((obj as any)[k] !== undefined) style[k] = (obj as any)[k];
      });
    }
    styleClipboardRef.current = style;
    useEditorStore.getState().forceRender((n: number) => n + 1);
  }, [fabricRef]);

  const pasteStyle = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !styleClipboardRef.current) return;
    const objs = canvas.getActiveObjects();
    if (!objs?.length) return;
    objs.forEach((obj: any) => {
      obj.set(styleClipboardRef.current as any);
      // Régie (regie/largeurTexte) : la zone d'un texte suit sa nouvelle taille de police
      ajusterAuTexte(obj);
      obj.setCoords();
    });
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: canvas.getActiveObject(), _historyLabel: "Style copié-collé" });
    useEditorStore.getState().forceRender((n: number) => n + 1);
  }, [fabricRef]);

  const copySelected = useCallback(async () => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObj) return;
    pasteCountRef.current = 0; // reset offset on every new copy
    annoncerCopieAuSysteme(selectedObj);
    // For multi-selection (ActiveSelection), copy each object individually
    const isMulti = selectedObj.type === "activeselection" || selectedObj.type === "activeSelection";
    if (isMulti && selectedObj._objects?.length) {
      const objects = selectedObj._objects as any[];
      objects.forEach((o: any) => stabilizeBlobSrc(o));
      clipboardRef.current = { _isMultiCopy: true, objects };
    } else {
      stabilizeBlobSrc(selectedObj);
      clipboardRef.current = selectedObj;
    }
    try {
      if (!isMulti) {
        const json = JSON.stringify(selectedObj.toObject(CUSTOM_PROPS));
        sessionStorage.setItem("selfizee_clipboard", json);
      }
    } catch { /* ignore */ }
  }, [fabricRef, selectedObj]);

  const pasteClipboard = useCallback(async () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    if (clipboardRef.current) {
      // Régie (regie/photosDuCadre) : 4 photos au plus ; sur un gabarit à miniatures, photo et miniature vont ensemble
      const colles = clipboardRef.current._isMultiCopy ? (clipboardRef.current.objects ?? []) : [clipboardRef.current];
      const nouvellesPhotos = photosAjouteesPar(colles);
      if (!(await autoriserAjout(canvas, nouvellesPhotos))) return;
      pasteCountRef.current += 1;
      const pasteOffset = 10 + pasteCountRef.current * 10; // 20, 30, 40 … px
      // Helper: clamp position inside design area
      const clampToDesign = (obj: any) => {
        const br = obj.getBoundingRect(true);
        const minX = BLEED_PX;
        const minY = BLEED_PX;
        const maxX = BLEED_PX + canvasWidth;
        const maxY = BLEED_PX + canvasHeight;
        // If object is completely outside, move to center of design area
        if (br.left + br.width < minX || br.left > maxX || br.top + br.height < minY || br.top > maxY) {
          obj.set({ left: BLEED_PX + canvasWidth / 2, top: BLEED_PX + canvasHeight / 2, originX: "center", originY: "center" });
          obj.setCoords();
        }
      };

      // Handle multi-object paste
      if (clipboardRef.current._isMultiCopy && clipboardRef.current.objects?.length) {
        const fabric = await import("fabric");
        const newObjects: any[] = [];
        for (const orig of clipboardRef.current.objects) {
          stabilizeBlobSrc(orig);
          const cloned = await orig.clone();
          cloned.set({ left: (cloned.left || 0) + pasteOffset, top: (cloned.top || 0) + pasteOffset });
          for (const k of Object.keys(orig)) { if (k.startsWith("_") && k !== "_shootLabel" && k !== "_objects") cloned[k] = orig[k]; }
          cloned._shootLabel = null;
          cloned.setCoords();
          clampToDesign(cloned);
          canvas.add(cloned);
          newObjects.push(cloned);
        }
        if (newObjects.length > 0) {
          const sel = new fabric.ActiveSelection(newObjects, { canvas });
          canvas.setActiveObject(sel);
          setSelectedObj(sel);
        }
        if (nouvellesPhotos) await apresAjoutDePhotos(canvas);
        canvas.requestRenderAll();
        return;
      }
      stabilizeBlobSrc(clipboardRef.current);
      const cloned = await clipboardRef.current.clone();
      cloned.set({ left: (cloned.left || 0) + pasteOffset, top: (cloned.top || 0) + pasteOffset });
      cloned.setCoords();
      clampToDesign(cloned);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const k of Object.keys(clipboardRef.current as any)) { if (k.startsWith("_") && k !== "_shootLabel" && k !== "_objects") cloned[k] = (clipboardRef.current as any)[k]; }
      cloned._shootLabel = null;
      if (cloned._isShootZone || cloned._shootIndex) {
        const fabricMod = await import("fabric");
        cloned._shootLocked = false; cloned._locked = false; cloned._ratioLocked = false;
        cloned.set({
          fill: new fabricMod.Pattern({ source: getCheckerCanvas(), repeat: "repeat" }),
          lockMovementX: false, lockMovementY: false, lockScalingX: false, lockScalingY: false,
          lockRotation: false, hasControls: true, selectable: true, evented: true, hoverCursor: "move",
          noScaleCache: true,
        });
      }
      canvas.add(cloned);
      if (cloned._isShootZone || cloned._shootIndex) {
        const fabric = await import("fabric");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const allShoots = canvas.getObjects().filter((o: any) => o._isShootZone || o._shootIndex);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        renumeroterShoots(allShoots);
        if (allShoots.length > 1) {
          for (const shoot of allShoots) {
            if (!shoot._shootLabel) {
              const lbl = new fabric.FabricText(`#${shoot._shootIndex}`, {
                left: (shoot.left || 0) + 8, top: (shoot.top || 0) + 6,
                originX: "left", originY: "top", fontSize: 16, fontFamily: "sans-serif",
                fontWeight: "bold", fill: "#4f46e5", selectable: false, evented: false,
              });
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (lbl as any)._isShootLabel = true; (lbl as any)._shootZone = shoot;
              shoot._shootLabel = lbl; canvas.add(lbl);
            }
          }
        }
      }
      if (nouvellesPhotos) await apresAjoutDePhotos(canvas);
      canvas.setActiveObject(cloned);
      canvas.requestRenderAll();
      return;
    }
    // Try sessionStorage fallback
    try {
      const stored = sessionStorage.getItem("selfizee_clipboard");
      if (stored) {
        const fabric = await import("fabric");
        const parsed = JSON.parse(stored);
        const [obj] = await fabric.util.enlivenObjects([parsed]);
        if (obj) {
          const nouvellesPhotos = photosAjouteesPar([obj]);
          if (!(await autoriserAjout(canvas, nouvellesPhotos))) return;
          (obj as any).set({ left: ((obj as any).left || 0) + 20, top: ((obj as any).top || 0) + 20 });
          canvas.add(obj as any);
          if (nouvellesPhotos) await apresAjoutDePhotos(canvas);
          canvas.setActiveObject(obj as any);
          canvas.requestRenderAll();
        }
      }
    } catch { /* ignore */ }
  }, [fabricRef]);

  const alignObjects = useCallback(async (alignment: "left" | "center-h" | "right" | "top" | "center-v" | "bottom" | "distribute-h" | "distribute-v") => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const sel = canvas.getActiveObject();
    if (!sel || (sel.type !== "activeselection" && sel.type !== "activeSelection")) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const objects: any[] = [...((sel as any)._objects || [])];
    if (objects.length < 2) return;

    // Inside an ActiveSelection, each child's left/top is RELATIVE to the
    // selection's transform, so applying an absolute-space delta produces
    // wrong results on rotated/scaled selections. Simplest correct fix:
    // break the ActiveSelection first (objects become independent, each
    // with absolute left/top in canvas coords), align them, then rebuild
    // a fresh ActiveSelection.
    canvas.discardActiveObject();
    canvas.requestRenderAll();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bounds = objects.map((o: any) => {
      const br = o.getBoundingRect();
      return { obj: o, left: br.left, top: br.top, right: br.left + br.width, bottom: br.top + br.height, cx: br.left + br.width / 2, cy: br.top + br.height / 2, w: br.width, h: br.height };
    });
    const minL = Math.min(...bounds.map((b: any) => b.left));
    const maxR = Math.max(...bounds.map((b: any) => b.right));
    const minT = Math.min(...bounds.map((b: any) => b.top));
    const maxB = Math.max(...bounds.map((b: any) => b.bottom));
    const cxAll = (minL + maxR) / 2;
    const cyAll = (minT + maxB) / 2;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    bounds.forEach((b: any) => {
      const o = b.obj;
      // Since objects are no longer inside an ActiveSelection, their
      // left/top are in absolute canvas coords and the delta applies
      // directly.
      switch (alignment) {
        case "left": o.set({ left: (o.left || 0) + (minL - b.left) }); break;
        case "center-h": o.set({ left: (o.left || 0) + (cxAll - b.cx) }); break;
        case "right": o.set({ left: (o.left || 0) + (maxR - b.right) }); break;
        case "top": o.set({ top: (o.top || 0) + (minT - b.top) }); break;
        case "center-v": o.set({ top: (o.top || 0) + (cyAll - b.cy) }); break;
        case "bottom": o.set({ top: (o.top || 0) + (maxB - b.bottom) }); break;
        case "distribute-h": break;
        case "distribute-v": break;
      }
      o.setCoords();
    });
    if (alignment === "distribute-h" && bounds.length >= 3) {
      const sorted = [...bounds].sort((a: any, b: any) => a.left - b.left);
      const totalGap = (maxR - minL) - sorted.reduce((sum: number, b: any) => sum + b.w, 0);
      const gap = totalGap / (sorted.length - 1);
      let x = sorted[0].left;
      sorted.forEach((b: any) => { b.obj.set({ left: (b.obj.left || 0) + (x - b.left) }); x += b.w + gap; b.obj.setCoords(); });
    }
    if (alignment === "distribute-v" && bounds.length >= 3) {
      const sorted = [...bounds].sort((a: any, b: any) => a.top - b.top);
      const totalGap = (maxB - minT) - sorted.reduce((sum: number, b: any) => sum + b.h, 0);
      const gap = totalGap / (sorted.length - 1);
      let y = sorted[0].top;
      sorted.forEach((b: any) => { b.obj.set({ top: (b.obj.top || 0) + (y - b.top) }); y += b.h + gap; b.obj.setCoords(); });
    }

    // Rebuild an ActiveSelection from the same objects so the user's
    // multi-selection is preserved after the alignment.
    const fabricMod = await import("fabric");
    const newSel = new fabricMod.ActiveSelection(objects, { canvas });
    canvas.setActiveObject(newSel);
    canvas.requestRenderAll();
    canvas.fire("object:modified", { target: newSel, _historyLabel: "Alignement" });
  }, [fabricRef]);

  /**
   * Centre l'élément sélectionné (ou la sélection multiple, d'un bloc) dans la page, sur un axe : « h » le place au
   * milieu de la largeur, « v » au milieu de la hauteur (demande du 21/12/2026). Sur un format découpé (bandelette +
   * carte souvenir), c'est le milieu de la partie où il se trouve : la bande ou la carte, pas le trait de découpe.
   * Mesuré sur son rectangle englobant : juste aussi pour un élément tourné, ou dont l'origine est au centre.
   */
  const centrerDansLaPage = useCallback((axe: "h" | "v") => {
    const canvas = fabricRef.current;
    // L'objet réel de Fabric (selectedObj peut être une copie sans méthodes)
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj) return;
    if (axe === "h" ? obj.lockMovementX : obj.lockMovementY) return;
    obj.setCoords();
    const br = obj.getBoundingRect();
    const cx = br.left + br.width / 2;
    const cy = br.top + br.height / 2;
    const partie = partieDuPoint(partiesDeLaPage(decoupes, BLEED_PX, canvasWidth, canvasHeight), cx, cy);
    if (axe === "h") obj.set({ left: (obj.left || 0) + ((partie.x1 + partie.x2) / 2 - cx) });
    else obj.set({ top: (obj.top || 0) + ((partie.y1 + partie.y2) / 2 - cy) });
    obj.setCoords();
    canvas.requestRenderAll();
    // Position affichée dans la barre du bas, et historique (Ctrl+Z)
    useEditorStore.getState().forceRender((n: number) => n + 1);
    canvas.fire("object:modified", { target: obj, _historyLabel: axe === "h" ? "Centrage horizontal" : "Centrage vertical" });
  }, [fabricRef, decoupes, BLEED_PX, canvasWidth, canvasHeight]);

  return {
    deleteSelected, duplicateSelected, bringForward, sendBackward, bringToFront, sendToBack,
    toggleLock, copySelected, pasteClipboard, alignObjects, centrerDansLaPage,
    copyStyle, pasteStyle, styleClipboardRef,
    clipboardRef, showShootDeleteAlert, setShowShootDeleteAlert,
  };
}
