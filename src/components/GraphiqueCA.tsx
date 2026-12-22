"use client";

import { useCallback } from "react";
import type { Granularite, PointSerie } from "@/lib/api";
import { euros, eurosRond, nombre } from "@/lib/format";
import { completer, libellePeriode, periodesDe, titrePeriode } from "@/lib/periodes";
import { axeCategorie, axeValeur, Graphique, type Jetons } from "./Graphique";

// Privatisations offertes (demande du 22/12/2026) : à 0 €, leur barre ne se voit pas. Elles sont dessinées en bande
// jaune sur toute la hauteur, comme les vacances, de leur début à leur fin, avec « Offert » écrit dessus.
const JAUNE_OFFERT = "#FACC15";
// Toujours le même tableau quand il n'y en a pas : sinon la courbe se redessine à chaque rendu
const AUCUNE_OFFERTE: { du: string; au: string; libelle: string; lieu?: string }[] = [];
const texteOffert = (fond: string) => (estSombre(fond) ? "#FDE68A" : "#854D0E");

/** Couleur de fond sombre ? (#rrggbb ou rgb(…)) : le libellé de la bande doit rester lisible dans les deux thèmes */
function estSombre(couleur: string): boolean {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(couleur);
  const rgb = hex ? hex.slice(1, 4).map((x) => parseInt(x, 16)) : (/rgba?\(([^)]+)\)/.exec(couleur)?.[1].split(/[\s,]+/).slice(0, 3).map(Number) ?? [255, 255, 255]);
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 128;
}

/** Texte saisi par un utilisateur, mis dans l'infobulle (du HTML) */
const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Évolution du CA sur la période, avec la même période N-1 en comparaison. */
export function GraphiqueCA({
  du,
  au,
  granularite,
  serie,
  serieN1,
  reperes = [],
  bandes = [],
  offertes = AUCUNE_OFFERTE,
  offertesAvecLieu = false,
  infosJour,
  ht = false,
}: {
  du: string;
  au: string;
  granularite: Granularite;
  serie: PointSerie[];
  serieN1?: PointSerie[];
  /** Repères verticaux (interventions SAV, événements…) : jour "AAAA-MM-JJ", libellé et étiquette courte */
  /** marketing : temps fort du calendrier marketing, dans sa propre couleur */
  reperes?: { jour: string; libelle: string; court?: string; marketing?: boolean }[];
  /** Périodes grisées (vacances scolaires…) */
  bandes?: { du: string; au: string; libelle: string; marketing?: boolean }[];
  /** Privatisations offertes : bandes jaunes, du début à la fin, et une ligne dans l'infobulle des périodes touchées */
  offertes?: { du: string; au: string; libelle: string; lieu?: string }[];
  /** Courbe de plusieurs lieux : le lieu est dit avec la privatisation offerte */
  offertesAvecLieu?: boolean;
  /** Ligne ajoutée à l'infobulle d'un jour (météo, férié…), en granularité jour */
  infosJour?: Record<string, string>;
  /** Montants HT (sinon TTC) : la série doit porter caHtCents */
  ht?: boolean;
}) {
  const option = useCallback(
    (j: Jetons) => {
      const periodes = periodesDe(du, au, granularite);
      const montant = (s: PointSerie[]) =>
        ht ? s.map((p) => ({ ...p, caTtcCents: p.caHtCents ?? Math.round(p.caTtcCents / 1.2), privatisationTtcCents: p.privatisationHtCents ?? p.privatisationTtcCents })) : s;
      const courant = completer(periodes, montant(serie));
      const n1 = serieN1 ? completer(periodes, montant(serieN1)) : null;
      const avecN1 = n1?.some((p) => p.nbVentes > 0);
      // Privatisations (forfaits, le jour du début) : barres à part de la courbe des ventes d'impression.
      // Les offertes n'ont pas de barre (0 €) : elles sont en bande
      const payantes = (p: PointSerie) => (p.nbPrivatisations ?? 0) - (p.nbPrivatisationsOffertes ?? 0);
      const avecPriv = courant.some((p) => payantes(p) > 0);
      // Chaque bande va de la période (jour, semaine, mois) qui contient son début à celle qui contient sa fin
      const placer = <B extends { du: string; au: string }>(liste: B[]) =>
        liste
          .map((b) => ({ b, i: Math.max(0, periodes.filter((p) => p <= b.du).length - 1), k: periodes.filter((p) => p <= b.au).length - 1 }))
          .filter(({ b, k }) => k >= 0 && b.au >= periodes[0] && b.du <= periodes[periodes.length - 1]);
      const offertesPlacees = placer(offertes);

      return {
        legend: { ...(avecN1 || avecPriv ? {} : { show: false }), top: 0, left: 0, icon: "roundRect", itemWidth: 12, itemHeight: 4, textStyle: { color: j.ink2 } },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "line", lineStyle: { color: j.axis } },
          formatter: (items: { dataIndex: number; seriesName: string; marker: string }[]) => {
            const i = items[0].dataIndex;
            const lignes = items.filter((it) => it.seriesName !== "Privatisations").map((it) => {
              const p = it.seriesName === "N-1" ? n1![i] : courant[i];
              // Une seule courbe : pas de nom de série (« Période : » n'apporte rien)
              return `${it.marker} ${avecN1 || avecPriv ? `${it.seriesName} : ` : ""}<b>${euros(p.caTtcCents)}</b> · ${nombre(p.nbVentes)} vente${p.nbVentes > 1 ? "s" : ""}`;
            });
            const pr = courant[i];
            if (payantes(pr) > 0) {
              const m = items.find((it) => it.seriesName === "Privatisations")?.marker ?? "";
              lignes.push(`${m} Privatisations : <b>${euros(pr.privatisationTtcCents ?? 0)}</b> · ${nombre(payantes(pr))}`);
              lignes.push(`<span style="color:${j.ink2}">Total : ${euros(pr.caTtcCents + (pr.privatisationTtcCents ?? 0))}</span>`);
            }
            // Les bandes ne réagissent pas à la souris : c'est ici qu'on lit laquelle est offerte
            for (const { b } of offertesPlacees.filter((o) => o.i <= i && i <= o.k)) {
              lignes.push(`<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${JAUNE_OFFERT};margin-right:5px"></span>Privatisation offerte (gratuite) : <b>${echapper(b.libelle)}</b>${offertesAvecLieu && b.lieu ? ` · ${echapper(b.lieu)}` : ""}`);
            }
            const info = granularite === "jour" ? infosJour?.[periodes[i]] : undefined;
            if (info) lignes.push(`<span style="color:${j.ink2}">${info}</span>`);
            const { titre, droite } = titrePeriode(periodes[i], granularite);
            return `<div style="display:flex;justify-content:space-between;gap:16px;font-weight:600;margin-bottom:4px"><span>${titre}</span>${droite ? `<span style="color:${j.ink2};font-weight:500">${droite}</span>` : ""}</div>${lignes.join("<br>")}`;
          },
        },
        xAxis: axeCategorie(j, periodes.map((p) => libellePeriode(p, granularite))),
        yAxis: axeValeur(j, (v: number) => eurosRond(v * 100)),
        series: [
          {
            name: avecPriv ? "Ventes" : "Période",
            type: "line",
            data: courant.map((p) => p.caTtcCents / 100),
            lineStyle: { width: 2, color: j.viz1 },
            itemStyle: { color: j.viz1 },
            symbol: "circle",
            symbolSize: 8,
            showSymbol: periodes.length <= 31,
            areaStyle: { color: j.viz1, opacity: 0.08 },
            markLine: reperes.length
              ? {
                  symbol: "none",
                  silent: false,
                  lineStyle: { color: j.ink2, type: "dashed", width: 1 },
                  label: { formatter: (p: { data: { court?: string } }) => p.data.court ?? "SAV", color: j.ink2, fontSize: 10, position: "end" },
                  tooltip: { formatter: (p: { name: string }) => p.name },
                  // Chaque repère tombe dans la période (jour, semaine, mois) qui le contient
                  // Hors de la période affichée : ignoré (sinon un férié à venir, le 11/11, tombait sur le dernier jour)
                  data: reperes
                    .filter((r) => r.jour >= du && r.jour <= au)
                    .map((r) => ({ r, i: periodes.filter((p) => p <= r.jour).length - 1 }))
                    .filter(({ i }) => i >= 0)
                    .map(({ r, i }) => ({ xAxis: i, name: r.libelle, court: r.court, ...(r.marketing ? { lineStyle: { color: j.viz2, type: "dashed", width: 1 }, label: { color: j.viz2 } } : {}) })),
                }
              : undefined,
            markArea: bandes.length || offertesPlacees.length
              ? {
                  silent: true,
                  itemStyle: { color: j.ink2, opacity: 0.07 },
                  label: { color: j.ink2, fontSize: 10, position: "insideTop" },
                  data: [
                    ...placer(bandes).map(({ b, i, k }) => [
                      // Période marketing (Coupe du monde…) : autre couleur, libellé en bas pour ne pas chevaucher les vacances
                      { xAxis: i, name: b.libelle, ...(b.marketing ? { itemStyle: { color: j.viz2, opacity: 0.1 }, label: { position: "insideBottom", color: j.viz2 } } : {}) },
                      { xAxis: k },
                    ]),
                    // Privatisation offerte : jaune léger ; libellé sous celui des vacances, qui est tout en haut
                    ...offertesPlacees.map(({ i, k }) => [
                      { xAxis: i, name: "Offert", itemStyle: { color: JAUNE_OFFERT, opacity: 0.22 }, label: { position: "insideTop", distance: 20, color: texteOffert(j.surface), fontWeight: 600 } },
                      { xAxis: k },
                    ]),
                  ],
                }
              : undefined,
          },
          ...(avecPriv
            ? [
                {
                  name: "Privatisations",
                  type: "bar",
                  data: courant.map((p) => (p.privatisationTtcCents ?? 0) / 100),
                  barMaxWidth: 14,
                  itemStyle: { color: j.viz3, borderRadius: [4, 4, 0, 0] },
                },
              ]
            : []),
          ...(avecN1
            ? [
                {
                  name: "N-1",
                  type: "line",
                  data: n1!.map((p) => p.caTtcCents / 100),
                  lineStyle: { width: 2, color: j.viz2, type: "dashed" },
                  itemStyle: { color: j.viz2 },
                  symbol: "circle",
                  symbolSize: 8,
                  showSymbol: false,
                },
              ]
            : []),
        ],
      };
    },
    [du, au, granularite, serie, serieN1, reperes, bandes, offertes, offertesAvecLieu, infosJour, ht]
  );

  return (
    <>
      <Graphique
        option={option}
        description={`Chiffre d'affaires ${ht ? "HT" : "TTC"} par ${granularite} du ${du} au ${au}${offertes.length ? `, ${offertes.length} privatisation${offertes.length > 1 ? "s" : ""} offerte${offertes.length > 1 ? "s" : ""}` : ""}`}
      />
      {offertes.length > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-2">
          <i aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: JAUNE_OFFERT, opacity: 0.6 }} />
          {offertes.length > 1 ? `${offertes.length} privatisations offertes` : "privatisation offerte"} (gratuite, 0 € au chiffre d&apos;affaires)
        </p>
      )}
    </>
  );
}
