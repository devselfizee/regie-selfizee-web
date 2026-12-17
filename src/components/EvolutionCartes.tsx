"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { euros, nombre } from "@/lib/format";
import { Chargement, Erreur } from "@/components/Etat";
import { axeCategorie, axeValeur, Graphique, type Jetons } from "@/components/Graphique";

// Évolution par semaine des cartes d'un lieu (avenant « gestion des cartes », § 3 : tableau de bord du lieu). Crédit
// vendu (cartes du lieu) et crédit consommé aux bornes du lieu, en euros sur un seul axe ; les nombres (tirages, cartes)
// sont dans le tableau.

interface Semaine {
  semaine: string;
  venduCents: number;
  consommeCents: number;
  tiragesPayes: number;
  cartesUtilisees: number;
  cartesActivees: number;
}

const PERIODES = [12, 26, 52] as const;
const court = (ymd: string) => ymd.slice(8, 10) + "/" + ymd.slice(5, 7);

export function EvolutionCartes({ lieuId }: { lieuId: number }) {
  const [semaines, setSemaines] = useState<(typeof PERIODES)[number]>(12);
  const { data, error } = useQuery({
    queryKey: ["cartes-lieu", "stats", "semaines", lieuId, semaines],
    queryFn: () => api<Semaine[]>(`/cartes-lieu/stats/semaines${qs({ lieuId, semaines })}`),
  });

  const option = useCallback(
    (j: Jetons) => ({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (p: { axisValue: string; marker: string; seriesName: string; value: number }[]) =>
          `Semaine du ${p[0]?.axisValue}<br/>` + p.map((x) => `${x.marker}${x.seriesName} : <b>${euros(Math.round(x.value * 100))}</b>`).join("<br/>"),
      },
      legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 12, itemHeight: 4, textStyle: { color: j.ink2 } },
      xAxis: axeCategorie(j, (data ?? []).map((s) => court(s.semaine))),
      yAxis: axeValeur(j, (v: number) => `${v} €`),
      series: [
        {
          name: "Crédit vendu",
          type: "bar",
          data: (data ?? []).map((s) => s.venduCents / 100),
          barMaxWidth: 18,
          barGap: "15%",
          itemStyle: { color: j.viz1, borderRadius: [4, 4, 0, 0] },
        },
        {
          name: "Crédit consommé aux bornes",
          type: "bar",
          data: (data ?? []).map((s) => s.consommeCents / 100),
          barMaxWidth: 18,
          itemStyle: { color: j.viz2, borderRadius: [4, 4, 0, 0] },
        },
      ],
    }),
    [data]
  );

  const vide = data?.every((s) => !s.venduCents && !s.consommeCents && !s.tiragesPayes && !s.cartesActivees);

  return (
    <section className="carte mb-5 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Évolution par semaine</h2>
        <div className="ml-auto flex gap-1" role="group" aria-label="Période">
          {PERIODES.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={semaines === n}
              className={`rounded-md px-2.5 py-1 text-xs ${semaines === n ? "bg-ink text-surface" : "text-ink-2 hover:bg-line"}`}
              onClick={() => setSemaines(n)}
            >
              {n} semaines
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <Erreur erreur={error} />
      ) : !data ? (
        <Chargement />
      ) : vide ? (
        <p className="py-6 text-center text-sm text-ink-2">Aucun crédit vendu ni utilisé sur ces {semaines} semaines.</p>
      ) : (
        <>
          <Graphique option={option} hauteur={240} description={`Crédit vendu et crédit consommé par semaine, sur ${semaines} semaines`} />
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-ink-2">Voir le tableau</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm tabular">
                <thead className="text-left text-xs text-ink-2">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Semaine du</th>
                    <th className="py-1 pr-3 text-right font-medium">Crédit vendu</th>
                    <th className="py-1 pr-3 text-right font-medium">Consommé</th>
                    <th className="py-1 pr-3 text-right font-medium">Tirages payés</th>
                    <th className="py-1 pr-3 text-right font-medium">Cartes utilisées</th>
                    <th className="py-1 text-right font-medium">Cartes activées</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data].reverse().map((s) => (
                    <tr key={s.semaine} className="border-t border-line">
                      <td className="py-1 pr-3">{s.semaine.split("-").reverse().join("/")}</td>
                      <td className="py-1 pr-3 text-right">{euros(s.venduCents)}</td>
                      <td className="py-1 pr-3 text-right">{euros(s.consommeCents)}</td>
                      <td className="py-1 pr-3 text-right">{nombre(s.tiragesPayes)}</td>
                      <td className="py-1 pr-3 text-right">{nombre(s.cartesUtilisees)}</td>
                      <td className="py-1 text-right">{nombre(s.cartesActivees)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className="mt-1 text-xs text-ink-2">
            Semaines du lundi au dimanche, en nuits (une soirée qui finit après minuit compte pour son jour). Crédit vendu : cartes du lieu ; consommé : bornes du lieu.
          </p>
        </>
      )}
    </section>
  );
}
