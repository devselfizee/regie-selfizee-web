"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMoi } from "@/lib/session";
import { useDroits } from "@/lib/perms";
import { estPageAnalyses, useVoitMenu } from "./Analyses";
import { apresPilotage, SECTIONS_MENU } from "./sectionsMenu";
import { IconeMenu } from "./IconesMenu";

const BULLE =
  "pointer-events-none absolute left-full z-50 ml-2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 shadow-lg transition-opacity group-hover/tip:opacity-100";

/**
 * Barre latérale des comptes clients (realm « regie ») : même apparence que celle de la plateforme Konitys (Sidebar
 * chargée en ligne pour les salariés), reprise classe pour classe, sans rien charger de la plateforme.
 */
export function MenuClient() {
  const chemin = usePathname();
  const moi = useMoi();
  const a = useDroits();
  const voit = useVoitMenu();
  // Même préférence que la barre de la plateforme (k_sidebar_collapsed)
  const [replie, setReplie] = useState(() => {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem("k_sidebar_collapsed") === "1";
    } catch {
      return false; // stockage indisponible
    }
  });
  const basculer = () =>
    setReplie((v) => {
      try {
        localStorage.setItem("k_sidebar_collapsed", v ? "0" : "1");
      } catch {
        /* stockage indisponible */
      }
      return !v;
    });

  const { data: compteur } = useQuery({
    queryKey: ["alertes", "compteur"],
    queryFn: () => api<{ nouvelles: number; critiques: number }>("/alertes/compteur"),
    enabled: a("pages.alertes.view"),
    refetchInterval: 60_000,
  });
  const nbAlertes = compteur?.nouvelles ?? 0;

  // Sans la liste des lieux mais rattaché à des lieux : « Mon lieu » / « Mes lieux » sous « Pilotage », pour garder le
  // tableau de bord en haut du menu (retour de Sébastien du 14/12), comme pour les salariés
  const mesLieux = !a("pages.lieux.view") ? moi.lieux : [];
  const sections = apresPilotage(
    SECTIONS_MENU.map((s) => ({ libelle: s.libelle, liens: s.liens.filter((l) => voit(l.perm)) })).filter((s) => s.liens.length),
    mesLieux.length
      ? [{ libelle: mesLieux.length === 1 ? "Mon lieu" : "Mes lieux", liens: mesLieux.map((l) => ({ href: `/lieux/${l.id}`, libelle: mesLieux.length === 1 ? "Mon lieu" : l.enseigne, icone: "MapPin" })) }]
      : []
  );

  // Entrée surlignée : celle qui contient la page (le plus long chemin qui correspond)
  const cles = sections.flatMap((s) => s.liens.map((l) => l.href)).join("|");
  const actif = estPageAnalyses(chemin)
    ? "/analyses"
    : (cles.split("|").filter((c) => (c === "/" ? chemin === "/" : chemin === c || chemin.startsWith(`${c}/`))).sort((x, y) => y.length - x.length)[0] ?? chemin);

  const classeLigne = (estActif: boolean) =>
    `group/tip relative flex w-full items-center gap-2.5 rounded-lg text-[13px] font-medium transition-all duration-150 ${replie ? "justify-center px-0 py-[7px]" : "px-2.5 py-[7px]"} ${
      estActif ? "bg-white/10 text-white" : "text-[var(--k-sidebar-text)] hover:bg-white/[0.06] hover:text-[var(--k-sidebar-text-active)]"
    }`;

  return (
    <aside
      className={`sticky top-12 flex h-[calc(100vh-48px)] shrink-0 flex-col transition-all duration-200 print:hidden ${replie ? "w-[52px]" : "w-[210px]"}`}
      style={{ backgroundColor: "var(--k-sidebar-bg)" }}
    >
      <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2" style={{ scrollbarWidth: "thin", scrollbarColor: "rgb(255 255 255 / 0.2) transparent" }}>
        {sections.map((s, i) => (
          <div key={s.libelle} className={i > 0 ? "mt-4" : ""}>
            {!replie && <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-widest text-[var(--k-sidebar-section)]">{s.libelle}</p>}
            {replie && i > 0 && <div className="mx-2 mb-2 border-t border-[var(--k-sidebar-border)]" />}
            <div className="space-y-0.5">
              {s.liens.map((l) => {
                const estActif = actif === l.href;
                const badge = l.href === "/alertes" && nbAlertes ? nbAlertes : undefined;
                return (
                  <Link key={l.href} href={l.href} className={classeLigne(estActif)} aria-current={estActif ? "page" : undefined}>
                    {estActif && <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-white" />}
                    <IconeMenu nom={l.icone} className="h-4 w-4 shrink-0" />
                    {!replie && <span className="truncate">{l.libelle}</span>}
                    {!replie && badge !== undefined && (
                      <span className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white/20 px-1.5 text-[10px] font-bold text-white">{badge}</span>
                    )}
                    {replie && <span className={BULLE}>{l.libelle}</span>}
                    {replie && badge !== undefined && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{badge}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="space-y-0.5 border-t border-[var(--k-sidebar-border)] px-2 py-2">
        <button type="button" onClick={basculer} className={classeLigne(false)}>
          {replie ? (
            <>
              <IconeMenu nom="ChevronRight" className="h-4 w-4 shrink-0" />
              <span className={BULLE}>Développer</span>
            </>
          ) : (
            <>
              <IconeMenu nom="ChevronLeft" className="h-4 w-4 shrink-0" />
              <span>Réduire</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
