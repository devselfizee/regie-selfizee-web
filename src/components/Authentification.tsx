"use client";

import { useEffect, useState, type ReactNode } from "react";
import { authActive, compteDuDomaine, initialiserAuth, redirectionVersClients, type SorteCompte } from "@/lib/auth";

/**
 * N'affiche l'application qu'une fois l'utilisateur connecté via Keycloak. L'adresse décide de la connexion
 * (07/12/2026) : sur l'adresse des clients (NEXT_PUBLIC_DOMAINE_CLIENTS), connexion client (realm « regie ») ; partout
 * ailleurs, connexion salarié. Plus d'accueil qui demande l'e-mail.
 */
export function Authentification({ children }: { children: ReactNode }) {
  // null côté serveur (l'adresse n'est connue que dans le navigateur) : écran « Connexion… »
  const [compte] = useState<SorteCompte | null>(() => (authActive && !redirectionVersClients() ? compteDuDomaine() : null));
  const [etat, setEtat] = useState<"attente" | "ok" | "erreur">(authActive ? "attente" : "ok");

  useEffect(() => {
    if (!authActive) return;
    // Ancien lien d'invitation (/?compte=client) sur l'adresse des salariés : vers l'adresse des clients
    const vers = redirectionVersClients();
    if (vers) window.location.replace(vers);
  }, []);

  useEffect(() => {
    if (!authActive || !compte) return;
    initialiserAuth(compte)
      .then(() => setEtat("ok"))
      .catch((err) => {
        console.error("Keycloak :", err);
        setEtat("erreur");
      });
  }, [compte]);

  if (etat === "attente") {
    return <p className="w-full py-20 text-center text-sm text-ink-muted">Connexion…</p>;
  }
  if (etat === "erreur") {
    return (
      <div className="w-full py-20 text-center text-sm text-ink-2">
        Erreur d&apos;authentification.{" "}
        <button type="button" className="text-accent underline" onClick={() => window.location.reload()}>Réessayer</button>
      </div>
    );
  }
  return <>{children}</>;
}
