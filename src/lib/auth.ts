import type Keycloak from "keycloak-js";
import { compteALaPlace, oublierALaPlace } from "./commeCompte";

// Même fonctionnement que l'API : sans NEXT_PUBLIC_KEYCLOAK_URL (dev local), pas d'authentification.
export const KEYCLOAK_URL = process.env.NEXT_PUBLIC_KEYCLOAK_URL ?? "";
export const authActive = KEYCLOAK_URL !== "";
const REALM_SALARIES = process.env.NEXT_PUBLIC_KEYCLOAK_REALM || "konitys";
// Realm des clients de la Régie (option 2 du 20/11/2026)
const REALM_CLIENTS = (process.env.NEXT_PUBLIC_KEYCLOAK_REGIE_REALM ?? "").trim();
// Adresse des clients (02/12/2026, ex. regie-client.orkessidev.com) : sur ce domaine, connexion client ; sur toute autre
// adresse, connexion salarié. Plus d'accueil qui demande l'e-mail (07/12/2026) : sans ce domaine (ou sans realm des
// clients), seuls les salariés peuvent se connecter.
const DOMAINE_CLIENTS = (process.env.NEXT_PUBLIC_DOMAINE_CLIENTS ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
export const connexionClientsActive = authActive && REALM_CLIENTS !== "" && REALM_CLIENTS !== REALM_SALARIES && DOMAINE_CLIENTS !== "";
const surDomaineClients = () => window.location.hostname.toLowerCase() === DOMAINE_CLIENTS.replace(/:\d+$/, "");

/** Salarié (realm konitys) ou client de la Régie (realm « regie ») */
export type SorteCompte = "salarie" | "client";

/** Sorte de compte imposée par l'adresse ; null côté serveur quand la connexion des clients existe */
export function compteDuDomaine(): SorteCompte | null {
  if (!connexionClientsActive) return "salarie";
  if (typeof window === "undefined") return null;
  return surDomaineClients() ? "client" : "salarie";
}

/**
 * Ancien lien client (invitation envoyée avant les deux adresses : « /?compte=client ») ouvert sur l'adresse des
 * salariés : l'adresse des clients où l'envoyer, sinon null.
 */
export function redirectionVersClients(): string | null {
  if (compteDuDomaine() !== "salarie" || !connexionClientsActive) return null;
  if (new URLSearchParams(window.location.search).get("compte") !== "client") return null;
  return `${window.location.protocol}//${DOMAINE_CLIENTS}/`;
}

/**
 * Vrai pour un client de la Régie connecté : pas d'en-tête ni de droits de la plateforme Konitys. Vrai aussi pour un
 * salarié connecté à la place d'un client (commeCompte.ts) : il voit la Régie comme ce client.
 */
export const estCompteClient = () => compteDuDomaine() === "client" || compteALaPlace() !== null;

/** Déconnexion, retour à la page de connexion de la même adresse */
export async function deconnecter() {
  // Se déconnecter quitte aussi le compte client à la place duquel on était
  oublierALaPlace();
  const kc = instance;
  if (kc) await kc.logout({ redirectUri: `${window.location.origin}/` });
  else window.location.assign("/");
}

let instance: Keycloak | null = null;

/** Initialise Keycloak (une seule fois) et force la connexion */
export async function initialiserAuth(compte: SorteCompte = "salarie"): Promise<Keycloak> {
  if (instance) return instance;
  const securise = window.isSecureContext;
  if (!securise) {
    // PROVISOIRE (déploiement en http, sans nom de domaine) : le navigateur ne fournit
    // crypto.randomUUID qu'en HTTPS, et keycloak-js en a besoin. getRandomValues, lui,
    // reste disponible en http. À retirer dès que le front est servi en HTTPS.
    console.warn("Front servi en HTTP : connexion Keycloak sans PKCE (provisoire)");
    if (!crypto.randomUUID) {
      Object.defineProperty(crypto, "randomUUID", {
        configurable: true,
        value: () => {
          const o = crypto.getRandomValues(new Uint8Array(16));
          o[6] = (o[6] & 0x0f) | 0x40; // version 4
          o[8] = (o[8] & 0x3f) | 0x80; // variante RFC 4122
          const h = [...o].map((b) => b.toString(16).padStart(2, "0")).join("");
          return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
        },
      });
    }
  }
  const kc = await creerKeycloak(compte);
  // init lit le retour de Keycloak, puis on lance la connexion nous-mêmes si personne n'est connecté
  const redirectUri = window.location.href;
  await kc.init({
    checkLoginIframe: false,
    // Pas de "scope" explicite : Keycloak répond invalid_scope si un scope demandé n'est pas
    // rattaché au client. L'e-mail (indispensable à l'API) vient du scope "email" en Default sur le client.
    // PKCE (S256) a besoin de crypto.subtle, absent en http
    pkceMethod: securise ? "S256" : false,
    redirectUri,
  });
  if (!kc.authenticated) {
    await kc.login({ redirectUri });
    return new Promise<Keycloak>(() => undefined); // la page part vers Keycloak
  }
  instance = kc;
  return kc;
}

async function creerKeycloak(compte: SorteCompte) {
  const { default: KeycloakJs } = await import("keycloak-js");
  return new KeycloakJs({
    url: KEYCLOAK_URL,
    realm: compte === "client" ? REALM_CLIENTS : REALM_SALARIES,
    clientId: compte === "client" ? process.env.NEXT_PUBLIC_KEYCLOAK_REGIE_CLIENT_ID || "regie-selfizee" : process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID || "regie-selfizee",
  });
}

export const keycloak = () => instance;

/** Jeton d'accès valide (rafraîchi s'il expire dans moins de 30 s). */
export async function jeton(): Promise<string | null> {
  if (!authActive || !instance) return null;
  try {
    await instance.updateToken(30);
  } catch {
    await instance.login();
  }
  return instance.token ?? null;
}
