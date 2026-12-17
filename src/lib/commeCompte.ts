// Connexion d'un salarié à la place d'un compte client (09/12/2026).
//
// Le salarié garde sa propre connexion Keycloak. Le compte client choisi est retenu dans cet onglet (sessionStorage) et
// son id part dans l'en-tête X-Regie-Comme de chaque appel à l'API, qui vérifie le droit à chaque requête et répond
// comme elle le ferait au client : ses droits, ses lieux. Le front se comporte alors comme pour un client (menus,
// en-tête, droits lus dans /utilisateurs/moi). Par onglet : les autres onglets restent sur le compte du salarié.

const CLE = "regie:comme-compte";
export const EN_TETE_COMME = "X-Regie-Comme";

export interface CompteALaPlace {
  id: number;
  /** « Prénom Nom », pour les messages */
  nom: string;
  /** Page où revenir en quittant (la fiche de l'entreprise) */
  retour: string;
}

// Lu une fois par chargement de page : entrer ou sortir recharge toujours la page
let lu: CompteALaPlace | null | undefined;

/** Le compte client à la place duquel cet onglet est connecté, ou null */
export function compteALaPlace(): CompteALaPlace | null {
  if (typeof window === "undefined") return null;
  if (lu !== undefined) return lu;
  lu = null;
  try {
    const v = JSON.parse(window.sessionStorage.getItem(CLE) ?? "null") as Partial<CompteALaPlace> | null;
    if (v && Number.isInteger(v.id) && (v.id as number) > 0) {
      const retour = typeof v.retour === "string" && /^\/(?!\/)/.test(v.retour) ? v.retour : "/entreprises";
      lu = { id: v.id as number, nom: typeof v.nom === "string" ? v.nom : "", retour };
    }
  } catch {
    // Stockage indisponible ou valeur illisible : pas de connexion à la place
  }
  return lu;
}

/** En-tête à joindre aux appels de l'API quand l'onglet est connecté à la place d'un client */
export function enTetesComme(): Record<string, string> {
  const c = compteALaPlace();
  return c ? { [EN_TETE_COMME]: String(c.id) } : {};
}

/** Entre à la place du compte : la page est rechargée sur l'accueil, vu comme le client */
export function ouvrirALaPlace(c: { id: number; nom: string }) {
  try {
    window.sessionStorage.setItem(CLE, JSON.stringify({ id: c.id, nom: c.nom, retour: window.location.pathname }));
  } catch {
    throw new Error("Ce navigateur refuse de retenir la connexion (stockage de session indisponible).");
  }
  window.location.assign("/");
}

/** Oublie le compte client sans changer de page (déconnexion) */
export function oublierALaPlace() {
  try {
    window.sessionStorage.removeItem(CLE);
  } catch {
    // rien à oublier
  }
}

/** Revient à son propre compte, sur la page d'où l'on était parti */
export function revenirAMonCompte() {
  const retour = compteALaPlace()?.retour ?? "/";
  oublierALaPlace();
  window.location.assign(retour);
}
