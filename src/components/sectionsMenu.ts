import { PERM_ANALYSES, PERM_SUPER_ADMIN } from "./Analyses";

// Menu de la barre latérale (icônes Lucide), filtré selon les droits Konitys (une clé pages.<x>.view par entrée)
export const SECTIONS_MENU: { libelle: string; liens: { href: string; libelle: string; icone: string; perm: string }[] }[] = [
  {
    libelle: "Pilotage",
    liens: [
      { href: "/", libelle: "Tableau de bord", icone: "LayoutDashboard", perm: "pages.tableau_de_bord.view" },
      { href: "/monitoring", libelle: "Live monitoring", icone: "Activity", perm: "pages.monitoring.view" },
      // Dernières photos de tous les lieux (retour du 13/11)
      { href: "/photos", libelle: "Photos", icone: "Images", perm: "medias.view" },
      { href: "/papier", libelle: "État papier", icone: "Printer", perm: "pages.papier.view" },
      { href: "/alertes", libelle: "Alertes", icone: "Bell", perm: "pages.alertes.view" },
      // Chronologie de tout : téléchargements, publications, actions, alertes, bornes (retour du 14/11)
      { href: "/historique", libelle: "Timeline", icone: "History", perm: "bornes.view" },
      // Mentions : dans la cloche de la plateforme (notifications), plus de page dédiée
    ],
  },
  {
    libelle: "Parc",
    liens: [
      { href: "/lieux", libelle: "Lieux", icone: "MapPin", perm: "pages.lieux.view" },
      { href: "/bornes", libelle: "Bornes", icone: "Monitor", perm: "pages.bornes.view" },
      // Journal des événements chargés par les bornes, auto ou manuel (retour du 13/11)
      { href: "/telechargements", libelle: "Téléchargements", icone: "Download", perm: "bornes.view" },
      // Comportements, par heure, segments, géographique : une page à onglets (retour de Sébastien du 12/11)
      { href: "/analyses", libelle: "Analyses", icone: "ChartColumn", perm: PERM_ANALYSES },
      // Journal des bornes et erreurs d'import : techniques, rangés dans « Suivi technique » de la page Bornes
    ],
  },
  {
    libelle: "Transactions",
    liens: [
      { href: "/paiements", libelle: "Paiements", icone: "Receipt", perm: "pages.paiements.view" },
      { href: "/reversements", libelle: "Commissions", icone: "Banknote", perm: "pages.commissions.view" },
      { href: "/codes", libelle: "Codes de remise", icone: "Ticket", perm: "pages.codes_remise.view" },
      { href: "/rentabilite", libelle: "Rentabilité", icone: "TrendingUp", perm: "pages.rentabilite.view" },
      { href: "/rapprochement", libelle: "Rapprochement", icone: "Scale", perm: "pages.rapprochement.view" },
    ],
  },
  {
    libelle: "Commercial",
    liens: [
      { href: "/prospects", libelle: "Prospects", icone: "Target", perm: "pages.prospects.view" },
      // Apporteurs d'affaires (demande du 17/11) : leur gestion, et le point mensuel de chacun
      { href: "/apporteurs", libelle: "Apporteurs", icone: "Handshake", perm: "pages.apporteurs.view" },
      { href: "/mes-apports", libelle: "Mes apports", icone: "HandCoins", perm: "pages.mes_apports.view" },
    ],
  },
  {
    libelle: "Administration",
    liens: [
      { href: "/utilisateurs", libelle: "Utilisateurs", icone: "Users", perm: "pages.utilisateurs.view" },
      // Entreprises clientes et leurs comptes (option 2 du 20/11/2026) ; « Mon entreprise » pour le client admin
      { href: "/entreprises", libelle: "Entreprises clientes", icone: "Building2", perm: "pages.entreprises.view" },
      { href: "/mon-entreprise", libelle: "Mon entreprise", icone: "Building2", perm: "pages.mon_entreprise.view" },
      { href: "/parametres", libelle: "Paramètres", icone: "Settings", perm: "pages.parametres.view" },
      // Tous les événements de borne, tous lieux confondus : super admins seulement (13/11)
      { href: "/evenements", libelle: "Événements", icone: "CalendarDays", perm: PERM_SUPER_ADMIN },
    ],
  },
];


/** Insère des sections juste après « Pilotage » (en tête sans elle) : le tableau de bord reste le premier lien du menu */
export function apresPilotage<T extends { libelle?: string; label?: string }>(sections: T[], ajout: T[]): T[] {
  const i = sections.findIndex((s) => (s.libelle ?? s.label) === "Pilotage");
  return [...sections.slice(0, i + 1), ...ajout, ...sections.slice(i + 1)];
}
