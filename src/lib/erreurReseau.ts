// Serveur injoignable : réseau coupé, API arrêtée ou en redémarrage. Le navigateur ne dit que « Failed to fetch »
// (« Load failed » sur iPhone), et le proxy devant l'API répond 502 à 504 sans message. Retour du 21/12 : l'ancien
// texte (« l'API est-elle démarrée (npm run dev dans api/) ? ») parlait aux développeurs, pas aux utilisateurs.
// Module sans dépendance : importé aussi par les composants des pages serveur (Etat).

export const MESSAGE_INJOIGNABLE = "Le serveur ne répond pas pour le moment. Vérifiez votre connexion internet, puis réessayez dans un instant.";

/** Message d'erreur du navigateur quand une requête n'a reçu aucune réponse (selon le navigateur) */
export const estErreurReseau = (message: string) => /failed to fetch|networkerror|load failed|network request failed/i.test(message);
