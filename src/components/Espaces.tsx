"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Providers } from "@/app/providers";
import { Coquille } from "./Coquille";
import { Authentification } from "./Authentification";
import { Session } from "@/lib/session";
import { ChargeurDroits, PageGuard } from "@/lib/perms";
import { estCompteClient } from "@/lib/auth";

// Pages publiques (invités, sans compte) : ni connexion Keycloak, ni barre ni menu de la plateforme
const PUBLIQUES = ["/mes-photos", "/c"];
// Pages plein écran (studio de cadres) : connecté, mais sans la barre ni le menu de la plateforme
const PLEIN_ECRAN = /^\/lieux\/\d+\/evenement\/studio\//;

export function Espaces({ children }: { children: ReactNode }) {
  const chemin = usePathname();
  if (PUBLIQUES.some((p) => chemin === p || chemin.startsWith(`${p}/`))) return <>{children}</>;
  // Droits Konitys : SDK chargé dès que le jeton existe ; la page « Accès refusé » reste hors de toute garde
  if (chemin === "/403") {
    return (
      <Authentification>
        <ChargeurDroits />
        {children}
      </Authentification>
    );
  }
  return (
    <Authentification>
      <ChargeurDroits />
      <Providers>
        <GardeAcces>
          <Session>{PLEIN_ECRAN.test(chemin) ? children : <Coquille>{children}</Coquille>}</Session>
        </GardeAcces>
      </Providers>
    </Authentification>
  );
}

/**
 * Accès à l'application : salarié → droit app.access du SDK Konitys ; client de la Régie → vérifié par <Session>
 * (ses droits viennent de l'API, et un refus s'y affiche avec le compte connecté).
 */
function GardeAcces({ children }: { children: ReactNode }) {
  if (estCompteClient()) return <>{children}</>;
  return <PageGuard perm="app.access">{children}</PageGuard>;
}
