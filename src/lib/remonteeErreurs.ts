"use client";

// Remontée des erreurs du navigateur en tickets (SDK ticket-flow, comme selfizee-booth-ui) : window.onerror,
// promesses rejetées, et toute réponse HTTP ≥ 400 d'un fetch.
//
// Initialisé ici plutôt que par « …/auto » pour pouvoir écarter ce qui n'est pas un bug : l'API de la Régie répond
// 404 « INTROUVABLE » exprès quand un lieu (ou un événement, une vente…) a été supprimé ou n'est pas dans le périmètre
// de la personne connectée. Ouvrir cette page n'est pas une panne : l'écran le dit, aucun ticket n'est créé
// (ticket du 30/11/2026 sur GET /api/lieux/18). Un 404 sur une route qui n'existe pas (front et API désaccordés) n'a
// pas ce corps de réponse et reste remonté, comme les 5xx et les erreurs réseau.
//
// Configuration : NEXT_PUBLIC_TICKET_FLOW_URL / _PROJECT / _TOKEN ; s'il en manque une, le SDK reste éteint.

import { initTicketFlow } from "@devselfizee/ticket-flow-reporter";

type Rapport = Parameters<NonNullable<Parameters<typeof initTicketFlow>[0]["beforeSend"]>>[0];

/** Vrai pour une réponse « introuvable » voulue de l'API : pas un bug, pas de ticket. */
export function estIntrouvableAttendu(r: Pick<Rapport, "context" | "debug">): boolean {
  if (r.context?.status !== 404) return false;
  const reponse = (r.debug as { response?: { body?: unknown } } | undefined)?.response?.body;
  const corps = typeof reponse === "string" ? reponse : reponse === undefined ? "" : JSON.stringify(reponse);
  return /"error"\s*:\s*"INTROUVABLE"/.test(corps);
}

let lance = false;

/** À appeler une fois, depuis un fichier « use client » (providers.tsx). */
export function lancerRemonteeErreurs() {
  if (lance || typeof window === "undefined") return;
  lance = true;
  const apiUrl = process.env.NEXT_PUBLIC_TICKET_FLOW_URL;
  const projectKey = process.env.NEXT_PUBLIC_TICKET_FLOW_PROJECT;
  const token = process.env.NEXT_PUBLIC_TICKET_FLOW_TOKEN;
  if (!apiUrl || !projectKey || !token) {
    console.warn("[ticket-flow] désactivé : NEXT_PUBLIC_TICKET_FLOW_URL, _PROJECT ou _TOKEN manquant");
    return;
  }
  initTicketFlow({
    projectKey,
    apiUrl,
    token,
    environment: process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_APP_VERSION,
    beforeSend: (rapport) => (estIntrouvableAttendu(rapport) ? null : rapport),
  });
}
