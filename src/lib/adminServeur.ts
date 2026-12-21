// Routes /editor-api du studio qui coûtent ou exposent un service de la plateforme (génération IA,
// détourage) : réservées à qui a le droit d'utiliser l'IA du studio. Elles ne voient pas la session Keycloak du
// navigateur : le studio envoie le jeton, l'API Régie le valide et contrôle le droit (GET /studio/ia/acces).
// Côté serveur uniquement (src/lib/api.ts tire Keycloak et ne s'importe pas ici).
//
// Jusqu'au 21/12/2026 ces routes lisaient le rôle « ADMIN » de /utilisateurs/moi : une colonne que l'API ne met plus
// à jour depuis les droits Konitys (09/11). L'IA était refusée, avec « reconnectez-vous », à tous ceux qui n'étaient
// pas ADMIN avant cette date. Le droit est maintenant décidé par l'API, comme partout ailleurs.

const API_REGIE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3003/api").replace(/\/+$/, "").replace(/(?<!\/api)$/, "/api");

/** Qui appelle (son e-mail, pour la limite par personne), ou le refus à renvoyer tel quel au studio. */
export type AccesIa = { email: string } | { refus: { status: number; message: string } };

const refus = (status: number, message: string): AccesIa => ({ refus: { status, message } });

/** Le droit d'utiliser l'IA du studio pour le jeton de la requête, contrôlé par l'API Régie. */
export async function accesIaDeLaRequete(req: Request): Promise<AccesIa> {
  const auth = req.headers.get("authorization");
  if (!auth) return refus(401, "Session expirée : reconnectez-vous.");
  let r: Response;
  try {
    r = await fetch(`${API_REGIE}/studio/ia/acces`, { headers: { Authorization: auth }, cache: "no-store" });
  } catch {
    return refus(502, "L'API de la Régie ne répond pas : réessayez dans un instant.");
  }
  if (r.status === 401) return refus(401, "Session expirée : reconnectez-vous.");
  if (r.status === 403) return refus(403, "Votre compte n'a pas accès à l'IA du studio.");
  if (!r.ok) return refus(502, "L'API de la Régie ne répond pas : réessayez dans un instant.");
  const moi = (await r.json().catch(() => ({}))) as { email?: string | null };
  return { email: moi.email ?? "inconnu" };
}
