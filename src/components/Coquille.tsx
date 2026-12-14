"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { deconnecter, estCompteClient, jeton } from "@/lib/auth";
import { useMoi } from "@/lib/session";
import { useDroits } from "@/lib/perms";
import { chargerPlateforme, PLATEFORME_URL, useTicketsPlateforme, type Plateforme, type Racine18 } from "@/lib/plateforme";
import { Navigation } from "./Navigation";
import { EnTeteClient } from "./EnTeteClient";
import { estPageAnalyses, OngletsAnalyses, useVoitMenu } from "./Analyses";
import { MenuClient } from "./MenuClient";
import { apresPilotage, SECTIONS_MENU as SECTIONS } from "./sectionsMenu";

/* eslint-disable @typescript-eslint/no-explicit-any -- composants React 18 chargés à l'exécution */

/** Rend un composant React 18 dans un conteneur à part (îlot), à l'abri du React 19 de l'application. */
function Ilot({ p, composant, proprietes, onErreur }: { p: Plateforme; composant: unknown; proprietes: Record<string, unknown>; onErreur: () => void }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const racine = useRef<Racine18 | null>(null);
  // Garde d'erreur React 18 : un plantage du composant distant bascule sur la navigation locale
  const Garde = useMemo(() => {
    const R = p.React;
    return class extends R.Component {
      state = { erreur: false };
      static getDerivedStateFromError() {
        return { erreur: true };
      }
      componentDidCatch(err: unknown) {
        console.warn("Composant de la plateforme en erreur, navigation locale utilisée :", err);
        (this as any).props.onErreur();
      }
      render() {
        return (this as any).state.erreur ? null : (this as any).props.children;
      }
    };
  }, [p]);

  useEffect(() => {
    racine.current = p.creerRacine(conteneur.current!);
    return () => {
      const r = racine.current;
      racine.current = null;
      setTimeout(() => r?.unmount()); // pas pendant le rendu React 19
    };
  }, [p]);

  useEffect(() => {
    racine.current?.render(p.React.createElement(Garde, { onErreur }, p.React.createElement(composant, proprietes)));
  });

  return <div ref={conteneur} className="k-scope" />;
}

/** En-tête et barre latérale de la plateforme Konitys ; navigation locale si la plateforme ne répond pas. */
export function Coquille({ children }: { children: ReactNode }) {
  const moi = useMoi();
  const router = useRouter();
  const chemin = usePathname();
  const [plateforme, setPlateforme] = useState<Plateforme | null>(null);
  // Client de la Régie (realm « regie ») : jamais l'en-tête ni le menu de la plateforme Konitys (sélecteur d'apps,
  // tickets, notifications) ; la navigation locale de la Régie seulement
  const client = estCompteClient();
  const [local, setLocal] = useState(client);
  const [jetonActuel, setJeton] = useState<string | null>(null);
  useTicketsPlateforme();
  const [replie, setReplie] = useState(() => {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem("k_sidebar_collapsed") === "1";
    } catch {
      return false; // stockage indisponible
    }
  });

  useEffect(() => {
    if (client) return;
    let fini = false;
    // Plateforme trop lente : on n'attend pas plus de 8 s pour afficher un menu
    const delai = setTimeout(() => !fini && setLocal(true), 8000);
    chargerPlateforme()
      .then((p) => {
        fini = true;
        setPlateforme(p);
        setLocal(false);
      })
      .catch((err) => {
        fini = true;
        console.warn("En-tête de la plateforme indisponible, navigation locale utilisée :", err);
        setLocal(true);
      });
    return () => clearTimeout(delai);
  }, [client]);

  // Jeton Keycloak pour les notifications de la plateforme, renouvelé régulièrement
  useEffect(() => {
    if (client) return;
    const maj = () => jeton().then(setJeton).catch(() => setJeton(null));
    maj();
    const t = setInterval(maj, 4 * 60_000);
    return () => clearInterval(t);
  }, [client]);

  // Droits du menu : les clés accordées, et leur empreinte (dépendance du menu mémorisé)
  const a = useDroits();
  const voit = useVoitMenu();
  const permis = new Set(SECTIONS.flatMap((s) => s.liens.map((l) => l.perm)).filter((p) => voit(p)));
  const cleDroits = [...permis].join("|");
  const voitAlertes = a("pages.alertes.view");
  // Sans la liste des lieux mais rattaché à des lieux (client) : une section « Mon lieu » / « Mes lieux » sous « Pilotage »
  const mesLieux = !a("pages.lieux.view") ? moi.lieux : [];
  const cleMesLieux = mesLieux.map((l) => `${l.id}:${l.enseigne}`).join("|");

  const { data: compteur } = useQuery({
    queryKey: ["alertes", "compteur"],
    queryFn: () => api<{ nouvelles: number; critiques: number }>("/alertes/compteur"),
    enabled: voitAlertes,
    refetchInterval: 60_000,
  });

  const nbAlertes = compteur?.nouvelles ?? 0;
  const sections = useMemo(() => {
    if (!plateforme) return [];
    const sectionLieux = mesLieux.length
      ? [{ label: mesLieux.length === 1 ? "Mon lieu" : "Mes lieux", items: mesLieux.map((l) => ({ icon: plateforme.icone("MapPin"), label: mesLieux.length === 1 ? "Mon lieu" : l.enseigne, path: `/lieux/${l.id}` })) }]
      : [];
    // « Mes lieux » sous « Pilotage » : le tableau de bord reste en haut du menu (retour de Sébastien du 14/12)
    return apresPilotage(SECTIONS.map((s) => ({
      label: s.libelle,
      items: s.liens
        .filter((l) => permis.has(l.perm))
        .map((l) => ({
          icon: plateforme.icone(l.icone),
          label: l.libelle,
          path: l.href,
          ...(l.href === "/alertes" && nbAlertes ? { badge: nbAlertes } : {}),
        })),
    })).filter((s) => s.items.length), sectionLieux);
    // permis et mesLieux : recalculés à chaque rendu, comparés par leur clé texte
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plateforme, cleDroits, cleMesLieux, nbAlertes]);

  // La barre latérale ne surligne que le chemin exact : on lui donne l'entrée de menu qui contient la page
  const cheminActif = useMemo(() => {
    if (estPageAnalyses(chemin)) return "/analyses";
    const chemins = sections.flatMap((s) => s.items.map((i) => i.path));
    return chemins.filter((c) => (c === "/" ? chemin === "/" : chemin === c || chemin.startsWith(`${c}/`))).sort((a, b) => b.length - a.length)[0] ?? chemin;
  }, [sections, chemin]);

  const naviguer = (cible: string) => (/^https?:\/\//.test(cible) ? window.location.assign(cible) : router.push(cible));
  const replier = (valeur?: boolean) =>
    setReplie((v) => {
      const suivant = typeof valeur === "boolean" ? valeur : !v;
      try {
        localStorage.setItem("k_sidebar_collapsed", suivant ? "1" : "0");
      } catch {
        /* stockage indisponible */
      }
      return suivant;
    });

  // Compte client : un en-tête de la Régie (pas celui de la plateforme), la même barre latérale que les salariés
  // (reproduite localement) et la page ; sur téléphone, la barre horizontale
  if (client) {
    return (
      <div className="flex min-h-screen flex-col">
        <EnTeteClient />
        <div className="md:hidden print:hidden">
          <Navigation sousEntete sansCompte />
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="hidden shrink-0 md:block print:hidden">
            <MenuClient />
          </div>
          <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-8 print:p-0">
            {estPageAnalyses(chemin) && <OngletsAnalyses />}
            {children}
          </main>
        </div>
      </div>
    );
  }

  if (local) {
    return (
      <div className="min-h-full md:flex">
        <Navigation />
        <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-8 print:p-0">
          {estPageAnalyses(chemin) && <OngletsAnalyses />}
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="sticky top-0 z-40 print:hidden">
        {plateforme ? (
          <Ilot
            p={plateforme}
            composant={plateforme.HeaderBar}
            onErreur={() => setLocal(true)}
            proprietes={{
              user: { firstName: moi.prenom ?? "", lastName: moi.nom ?? "", email: moi.email, username: moi.email },
              onLogout: () => deconnecter(),
              currentAppName: "Régie Selfizee",
              onNavigate: naviguer,
              platformUrl: PLATEFORME_URL,
              authToken: jetonActuel ?? undefined,
            }}
          />
        ) : (
          <div className="h-12 border-b border-[#D6DFED] bg-gradient-to-r from-white to-blue-50" />
        )}
      </div>
      {/* Sur téléphone, l'en-tête de la plateforme n'a pas de menu : notre barre de navigation horizontale le remplace */}
      <div className="md:hidden print:hidden">
        <Navigation sousEntete />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="menu-plateforme hidden shrink-0 md:block print:hidden">
          {plateforme ? (
            <Ilot
              p={plateforme}
              composant={plateforme.Sidebar}
              onErreur={() => setLocal(true)}
              proprietes={{ sections, activePath: cheminActif, onNavigate: naviguer, collapsed: replie, onCollapse: replier, platformUrl: PLATEFORME_URL }}
            />
          ) : (
            <div className="sticky top-12 h-[calc(100vh-48px)] w-[210px] bg-[#1E2A40]" />
          )}
        </div>
        <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-8 print:p-0">
          {estPageAnalyses(chemin) && <OngletsAnalyses />}
          {children}
        </main>
      </div>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
