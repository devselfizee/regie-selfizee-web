"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type LieuListe } from "@/lib/api";
import { ChoixLieu } from "./ChoixLieu";
import { dernierWeekEnd } from "./Filtres";
import { useMoi } from "@/lib/session";
import { estCompteClient } from "@/lib/auth";

const PARCS = [
  { valeur: "SELFIZEE", libelle: "Parc Selfizee" },
  { valeur: "CLIENT", libelle: "Parc client" },
  { valeur: "TEST", libelle: "Parc test" },
] as const;

/**
 * Compte client (ou salarié connecté à sa place) : les parcs de ses lieux, sans doublon ; null pour un salarié.
 * Un seul parc : pas de filtre de parc ; plusieurs : seulement les siens, son parc client par défaut (retour de Sébastien du 14/12).
 */
export function useParcsClient(): string[] | null {
  const moi = useMoi();
  if (!estCompteClient() || !moi.lieux.length) return null;
  return PARCS.map((p) => p.valeur).filter((v) => moi.lieux.some((l) => (l.parc ?? "SELFIZEE") === v));
}

// Filtres du tableau de bord (parc, lieu, période), repris par les pages d'analyse (retour de Sébastien du 12/11)

export const ymd = (d: Date) => d.toISOString().slice(0, 10);
// Aujourd'hui en heure de Paris, à minuit UTC (dates « métier »)
export const aujourdhui = () => new Date(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date()) + "T00:00:00Z");
export const plusJours = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const lundi = (d: Date) => plusJours(d, -((d.getUTCDay() + 6) % 7));

export const PERIODES: { cle: string; libelle: string; calcul?: () => { du: Date; au: Date } }[] = [
  { cle: "jour", libelle: "Aujourd'hui", calcul: () => ({ du: aujourdhui(), au: aujourdhui() }) },
  { cle: "hier", libelle: "Hier", calcul: () => ({ du: plusJours(aujourdhui(), -1), au: plusJours(aujourdhui(), -1) }) },
  // Celui en cours le samedi et le dimanche, sinon le précédent (jamais celui à venir)
  { cle: "we", libelle: "Ce week-end", calcul: () => dernierWeekEnd(aujourdhui()) },
  { cle: "7j", libelle: "7 derniers jours", calcul: () => ({ du: plusJours(aujourdhui(), -6), au: aujourdhui() }) },
  { cle: "30j", libelle: "30 derniers jours", calcul: () => ({ du: plusJours(aujourdhui(), -29), au: aujourdhui() }) },
  { cle: "semaine", libelle: "Cette semaine", calcul: () => ({ du: lundi(aujourdhui()), au: aujourdhui() }) },
  { cle: "semaine-1", libelle: "Semaine dernière", calcul: () => ({ du: plusJours(lundi(aujourdhui()), -7), au: plusJours(lundi(aujourdhui()), -1) }) },
  {
    cle: "mois",
    libelle: "Ce mois",
    calcul: () => {
      const a = aujourdhui();
      return { du: new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)), au: a };
    },
  },
  {
    cle: "mois-1",
    libelle: "Mois précédent",
    calcul: () => {
      const a = aujourdhui();
      return { du: new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() - 1, 1)), au: new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 0)) };
    },
  },
  {
    cle: "annee",
    libelle: "Cette année",
    calcul: () => {
      const a = aujourdhui();
      return { du: new Date(Date.UTC(a.getUTCFullYear(), 0, 1)), au: a };
    },
  },
  { cle: "perso", libelle: "Période personnalisée" },
];

export interface EtatFiltresPage {
  cle: string;
  perso: { du: string; au: string };
  /** Parc Selfizee par défaut : les clients en location financière à part (demande de Sébastien) */
  parc: string;
  lieuId: string;
}

/** Période, parc et lieu choisis ; un lieu choisi l'emporte sur le parc */
/** Parc choisi par défaut : le parc client d'un client qui en a un, sinon son seul parc ; Selfizee pour un salarié */
export const parcParDefaut = (parcsClient: string[] | null) =>
  parcsClient ? (parcsClient.includes("CLIENT") ? "CLIENT" : (parcsClient[0] ?? "")) : "SELFIZEE";

export function useFiltresPage(cleInitiale = "jour") {
  const parcsClient = useParcsClient();
  const [etat, setEtat] = useState<EtatFiltresPage>(() => ({
    cle: cleInitiale,
    perso: { du: ymd(plusJours(aujourdhui(), -29)), au: ymd(aujourdhui()) },
    parc: parcParDefaut(parcsClient),
    lieuId: "",
  }));
  const choisie = PERIODES.find((p) => p.cle === etat.cle);
  const { du, au } = choisie?.calcul ? (({ du, au }) => ({ du: ymd(du), au: ymd(au) }))(choisie.calcul()) : etat.perso;
  return {
    etat,
    set: (m: Partial<EtatFiltresPage>) => setEtat((e) => ({ ...e, ...m })),
    du,
    au,
    lieuId: etat.lieuId || undefined,
    parc: etat.lieuId ? undefined : etat.parc || undefined,
    parcsClient,
  };
}

export type FiltresPageEtat = ReturnType<typeof useFiltresPage>;

/** Granularité de la courbe selon la durée de la période */
export const granulariteAuto = (du: string, au: string): "jour" | "semaine" | "mois" => {
  const jours = (new Date(au).getTime() - new Date(du).getTime()) / 86_400_000 + 1;
  return jours <= 31 ? "jour" : jours <= 120 ? "semaine" : "mois";
};

/** Parc, lieu et période, sur la ligne du titre de la page ; sansLieu : la période seule (fiche lieu) */
export function FiltresPage({ f, prefixe, onPeriode, sansLieu = false }: { f: FiltresPageEtat; prefixe: string; onPeriode?: () => void; sansLieu?: boolean }) {
  const { etat, set } = f;
  const lieux = useQuery({ queryKey: ["lieux", "tdb"], queryFn: () => api<LieuListe[]>("/lieux"), staleTime: 5 * 60_000, enabled: !sansLieu });
  return (
    <>
      {!sansLieu && (
        <>
      {/* Client dont les lieux sont tous dans un même parc : pas de choix de parc, il ne voit que ses lieux */}
      {(!f.parcsClient || f.parcsClient.length > 1) && (
        <select id={`${prefixe}-parc`} aria-label="Parc" className="champ !w-auto" value={etat.parc} onChange={(e) => set({ parc: e.target.value })} disabled={!!etat.lieuId}>
          {PARCS.filter((p) => !f.parcsClient || f.parcsClient.includes(p.valeur)).map((p) => (
            <option key={p.valeur} value={p.valeur}>{p.libelle}</option>
          ))}
          <option value="">Tous les parcs</option>
        </select>
      )}
      <div className="w-72 max-w-full">
        <ChoixLieu
          id={`${prefixe}-lieu`}
          lieux={(lieux.data ?? []).filter((l) => l.statut === "ACTIF" && (!etat.parc || l.parc === etat.parc))}
          valeur={etat.lieuId}
          onChange={(lieuId) => set({ lieuId })}
        />
      </div>
        </>
      )}
      <select
        id={`${prefixe}-periode`}
        aria-label="Période"
        className="champ !w-auto"
        value={etat.cle}
        onChange={(e) => {
          set({ cle: e.target.value });
          onPeriode?.();
        }}
      >
        {PERIODES.map((p) => <option key={p.cle} value={p.cle}>{p.libelle}</option>)}
      </select>
      {etat.cle === "perso" && (
        <>
          <input id={`${prefixe}-du`} aria-label="Du" type="date" className="champ !w-auto" value={etat.perso.du} max={etat.perso.au} onChange={(e) => e.target.value && set({ perso: { ...etat.perso, du: e.target.value } })} />
          <input id={`${prefixe}-au`} aria-label="Au" type="date" className="champ !w-auto" value={etat.perso.au} min={etat.perso.du} onChange={(e) => e.target.value && set({ perso: { ...etat.perso, au: e.target.value } })} />
        </>
      )}
    </>
  );
}
