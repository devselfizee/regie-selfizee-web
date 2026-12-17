"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ErreurApi } from "./api";
import { deconnecter, estCompteClient, keycloak } from "./auth";
import { definirDroitsClient } from "./perms";
import { compteALaPlace, revenirAMonCompte } from "./commeCompte";

export interface Moi {
  id: number;
  email: string;
  nom: string;
  prenom: string;
  /** Lieux rattachés (client) : son périmètre quand il n'a pas le droit de voir tous les lieux */
  lieuIds: number[];
  lieux: { id: number; enseigne: string; parc?: "SELFIZEE" | "CLIENT" | "TEST" }[];
  /** Admin de la plateforme : seul à pouvoir supprimer un lieu ou une borne */
  superAdmin?: boolean;
  /** KONITYS : salarié ; REGIE : client de la Régie (realm « regie ») */
  compte?: "KONITYS" | "REGIE";
  /** Compte client : son entreprise et ses droits (profil de l'Admin Panel, lus par l'API) */
  entreprise?: { id: number; nom: string } | null;
  droits?: string[];
  /** Compte client sans accès : pourquoi (profil absent, droits illisibles, profil sans app.access) */
  diagnostic?: DiagnosticAcces | null;
  /** Salarié connecté à la place de ce compte client (commeCompte.ts) ; null ou absent : la personne elle-même */
  connectePar?: { id: number; email: string; nom: string; prenom: string } | null;
}

export interface DiagnosticAcces {
  code: "SANS_PROFIL" | "PROFIL_SANS_ACCES" | "GATEWAY_NON_CONFIGURE" | "JETON_NON_OBTENU" | "LECTURE_ECHOUEE";
  profilId?: number;
  /** Plusieurs accès cochés */
  profilIds?: number[];
  nbDroits?: number;
  detail?: string;
}

/** Explication de l'écran « Accès non accordé » d'un compte client : à qui s'adresser, et le détail technique pour Selfizee */
export function expliquerDiagnostic(d: DiagnosticAcces | null | undefined): { message: string; technique: string } {
  const profil = d?.profilIds?.length ? `profils n° ${d.profilIds.join(", ")}` : d?.profilId ? `profil n° ${d.profilId}` : "profil";
  switch (d?.code) {
    case "SANS_PROFIL":
      return {
        message: "Aucun accès n'est coché sur votre compte. L'administrateur de votre entreprise ou Selfizee doit en cocher au moins un dans la fiche de votre compte.",
        technique: "SANS_PROFIL : users.profil_id et users.profil_ids vides.",
      };
    case "PROFIL_SANS_ACCES":
      return {
        message: "Le profil attribué à votre compte n'ouvre pas l'accès à la Régie. Selfizee doit le compléter dans l'Admin Panel.",
        technique: `PROFIL_SANS_ACCES : le ${profil} n'accorde pas la clé app.access (${d.nbDroits ?? 0} droit(s) « regie » lu(s)).${d.detail ? ` ${d.detail}.` : ""} Les droits sont gardés 5 min en cache.`,
      };
    case "GATEWAY_NON_CONFIGURE":
      return { message: "Votre espace client n'est pas encore relié au service des droits Selfizee. Contactez Selfizee.", technique: "GATEWAY_NON_CONFIGURE : adresse du gateway absente sur l'API." };
    case "JETON_NON_OBTENU":
      return {
        message: "La Régie n'a pas pu lire les droits de votre profil. Contactez Selfizee.",
        technique: `JETON_NON_OBTENU : compte de service regie-droits (identifiants du realm des salariés) : ${d.detail ?? "jeton refusé"}.`,
      };
    case "LECTURE_ECHOUEE":
      return {
        message: "Le service des droits Selfizee n'a pas répondu. Réessayez dans quelques minutes, puis contactez Selfizee.",
        technique: `LECTURE_ECHOUEE : lecture du ${profil} sur le gateway (/api/permissions/profiles/:id/permissions) : ${d.detail ?? "erreur"}.`,
      };
    default:
      return { message: "Votre compte client n'a pas (ou plus) accès à la Régie. Contactez l'administrateur de votre entreprise ou Selfizee.", technique: "" };
  }
}

const SessionContext = createContext<Moi | null>(null);

/** L'utilisateur connecté (disponible sous <Session>). */
export function useMoi(): Moi {
  const moi = useContext(SessionContext);
  if (!moi) throw new Error("useMoi hors de <Session>");
  return moi;
}

// Les droits (pages, actions) viennent de l'Admin Panel Konitys : voir src/lib/perms.tsx (usePerm, Gate, PageGuard)

/** Charge l'utilisateur de l'application ; bloque l'accès aux comptes non autorisés. */
export function Session({ children }: { children: ReactNode }) {
  const { data, error } = useQuery({
    queryKey: ["moi"],
    queryFn: () => api<Moi>("/utilisateurs/moi"),
    staleTime: Infinity,
    retry: false,
  });

  const client = estCompteClient();
  // Salarié connecté à la place d'un client : toujours un moyen de revenir à son compte, même quand rien ne s'affiche
  const aLaPlace = compteALaPlace();
  if (aLaPlace && (error || (data && !data.connectePar))) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-lg font-semibold">Connexion à la place du compte impossible</h1>
        <p className="mt-2 text-sm text-ink-2">
          {error?.message ?? "La Régie n'a pas pris en compte la connexion à la place de ce compte."}
        </p>
        {aLaPlace.nom && <p className="mt-3 text-sm">Compte demandé : <strong>{aLaPlace.nom}</strong></p>}
        <button type="button" className="bouton mt-6" onClick={() => revenirAMonCompte()}>
          Revenir à mon compte
        </button>
      </div>
    );
  }
  // Client sans accès à l'application (profil sans app.access) : même écran qu'un compte refusé
  const sansAcces = client && data && !data.droits?.includes("app.access");
  if (error || sansAcces) {
    const refuse = sansAcces || (error instanceof ErreurApi && error.corps.error === "ACCES_NON_ACCORDE");
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-lg font-semibold">{refuse ? "Accès non accordé" : "Connexion impossible"}</h1>
        <p className="mt-2 text-sm text-ink-2">
          {refuse
            ? client
              ? expliquerDiagnostic(data?.diagnostic).message
              : "Votre compte n'a pas encore accès à cette application. Demandez à un administrateur de vous ajouter avec votre adresse e-mail."
            : error?.message}
        </p>
        {refuse && client && expliquerDiagnostic(data?.diagnostic).technique && (
          <p className="mx-auto mt-3 max-w-sm rounded-lg bg-surface-2 px-3 py-2 text-left font-mono text-xs text-ink-muted">
            {expliquerDiagnostic(data?.diagnostic).technique}
          </p>
        )}
        {refuse && (
          <p className="mt-3 text-sm">
            Compte connecté :{" "}
            <strong>{data?.email ?? (error as ErreurApi | null)?.corps.email ?? "aucun e-mail transmis par Keycloak"}</strong>
          </p>
        )}
        {aLaPlace ? (
          <button type="button" className="bouton mt-6" onClick={() => revenirAMonCompte()}>
            Revenir à mon compte
          </button>
        ) : (
          keycloak() && (
            <button type="button" className="bouton-second mt-6" onClick={() => deconnecter()}>
              Se déconnecter
            </button>
          )
        )}
      </div>
    );
  }
  if (!data) return <p className="w-full py-20 text-center text-sm text-ink-muted">Chargement…</p>;
  // Droits du client posés avant d'afficher la page (ses PageGuard et Gate les lisent)
  if (client) definirDroitsClient(data.droits);
  return <SessionContext.Provider value={data}>{children}</SessionContext.Provider>;
}
