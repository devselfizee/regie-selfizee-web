// Causes des refus de paiement envoyées par les bornes (avenant ventes n° 5, 23/12/2026), miroir de
// api/src/stats/tempsTerminal.ts. Liste ouverte : une cause inconnue s'affiche telle quelle, côté « autre ».

export type CoteRefus = "carte" | "nous" | "invite" | "autre";

export const CAUSES_REFUS: Record<string, { libelle: string; cote: CoteRefus }> = {
  carte_expiree: { libelle: "Carte expirée", cote: "carte" },
  carte_mal_lue: { libelle: "Carte mal lue (retirée trop tôt)", cote: "carte" },
  carte_non_acceptee: { libelle: "Type de carte non accepté", cote: "carte" },
  carte_refusee: { libelle: "Carte refusée", cote: "carte" },
  code_faux: { libelle: "Code confidentiel faux", cote: "carte" },
  auth_porteur: { libelle: "Authentification du porteur échouée", cote: "carte" },
  banque_refus: { libelle: "Refus de la banque", cote: "carte" },
  carte_test: { libelle: "Carte de test", cote: "carte" },
  banque_injoignable: { libelle: "Banque injoignable (réseau du lieu)", cote: "nous" },
  indisponible: { libelle: "Terminal hors d'état de payer", cote: "nous" },
  terminal_pas_pret: { libelle: "Terminal pas prêt (maintenance)", cote: "nous" },
  annule_terminal: { libelle: "Paiement arrêté sur le terminal", cote: "invite" },
};

export const COTES_REFUS: Record<CoteRefus, string> = {
  carte: "côté carte",
  nous: "côté technique (Selfizee)",
  invite: "côté invité",
  autre: "autre",
};

export const libelleCause = (cause: string) => CAUSES_REFUS[cause]?.libelle ?? cause.replaceAll("_", " ");
export const coteCause = (cause: string): CoteRefus => CAUSES_REFUS[cause]?.cote ?? "autre";
