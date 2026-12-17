"use client";

// Éléments communs aux écrans des cartes du lieu (page Cartes du lieu, lots) : effets, origine des crédits, montants.

export type Effet = "DEBITE" | "OFFERT";
export const EFFETS: Record<Effet, string> = { DEBITE: "Débite un solde", OFFERT: "Tirages offerts" };

// Origine d'un crédit (avenant « gestion des cartes » du 07/12/2026, § 0 points 4 et 5) : seul « vendu » entre dans le CA
export type Origine = "VENDU" | "OFFERT" | "TEST";
export const ORIGINES: Record<Origine | "REPORT", string> = { VENDU: "Vendu", OFFERT: "Offert", TEST: "Test", REPORT: "Report" };

// Remplacement d'une carte : motif, et origine REPORT du solde reporté (déjà compté à la vente, hors CA, jamais saisie)
export type Motif = "PERDUE" | "VOLEE" | "ABIMEE";
export const MOTIFS: Record<Motif, string> = { PERDUE: "perdue", VOLEE: "volée", ABIMEE: "abîmée" };
const AIDE_ORIGINE = "« Vendu » entre dans le CA (facturé au lieu) ; « Offert » et « Test » n'y entrent pas.";

export function ChoixOrigine({ nom, valeur, onChange }: { nom: string; valeur: Origine | ""; onChange: (o: Origine) => void }) {
  return (
    <fieldset>
      <legend className="etiquette">Origine du crédit *</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {(["VENDU", "OFFERT", "TEST"] as Origine[]).map((o) => (
          <label key={o} className="flex items-center gap-1.5 text-sm">
            <input type="radio" name={nom} checked={valeur === o} onChange={() => onChange(o)} /> {ORIGINES[o]}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-2">{AIDE_ORIGINE}</p>
    </fieldset>
  );
}

/** « 6,50 » ou « 6.5 » → 650 ; null si ce n'est pas un montant */
export const centimes = (s: string): number | null => {
  const v = s.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
};
export const saisieEuros = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

// Validité relative (avenant « gestion des cartes », point 9) : « 12 mois », « 1 nuit » (la soirée)… à partir du premier
// crédit reçu au lieu, ou de l'arrivée au lieu pour une carte de tirages offerts
export type UniteValidite = "NUITS" | "MOIS";
export interface Validite {
  duree: number;
  unite: UniteValidite;
}

/** « 12 mois », « 1 nuit (la soirée) » */
export const texteDuree = (v: Validite) =>
  v.unite === "MOIS" ? `${v.duree} mois` : v.duree === 1 ? "1 nuit (la soirée)" : `${v.duree} nuits`;

/** Saisie → durée, null (aucune) ou "invalide" */
export function lireValidite(duree: string, unite: UniteValidite): Validite | null | "invalide" {
  if (!duree.trim()) return null;
  const n = Number(duree);
  if (!Number.isInteger(n) || n < 1 || n > (unite === "MOIS" ? 120 : 3650)) return "invalide";
  return { duree: n, unite };
}

export function ChampValidite({ duree, unite, onDuree, onUnite, effet }: { duree: string; unite: UniteValidite; onDuree: (v: string) => void; onUnite: (u: UniteValidite) => void; effet: Effet }) {
  return (
    <div className="block">
      <label htmlFor="validite-duree" className="etiquette">Durée de validité</label>
      <div className="flex gap-2">
        <input id="validite-duree" className="champ w-24" type="number" min={1} max={unite === "MOIS" ? 120 : 3650} placeholder="Aucune" value={duree} onChange={(e) => onDuree(e.target.value)} />
        <select className="champ" aria-label="Unité de la durée" value={unite} onChange={(e) => onUnite(e.target.value as UniteValidite)}>
          <option value="MOIS">mois</option>
          <option value="NUITS">nuit(s)</option>
        </select>
      </div>
      <p className="mt-1 text-xs text-ink-2">
        {effet === "OFFERT" ? "À partir de l'arrivée de la carte au lieu." : "À partir du premier crédit reçu au lieu (une carte vierge n'a pas commencé)."} 1 nuit : la soirée seulement.
      </p>
    </div>
  );
}

/** Zone de validité (avenant « gestion des cartes », § 4 bis) : où la carte est acceptée */
export type Zone = "LIEU" | "GROUPE" | "RESEAU";
export const ZONES: Record<Zone, string> = { LIEU: "Ce lieu seulement", GROUPE: "Les lieux de son entreprise", RESEAU: "Tout le réseau Selfizee" };

export function ChampZone({ valeur, onChange }: { valeur: Zone; onChange: (z: Zone) => void }) {
  return (
    <label className="block">
      <span className="etiquette">Où la carte est valable</span>
      <select className="champ" value={valeur} onChange={(e) => onChange(e.target.value as Zone)}>
        {(Object.keys(ZONES) as Zone[]).map((z) => (
          <option key={z} value={z}>{ZONES[z]}</option>
        ))}
      </select>
      <span className="mt-1 block text-xs text-ink-2">
        {valeur === "LIEU"
          ? "Prépayées vendues au lieu, personnel, forfaits : le lieu ne veut pas qu'elles servent ailleurs."
          : valeur === "GROUPE"
            ? "Chaîne ou franchise : tous les lieux de l'entreprise du lieu de la carte (fiche du lieu). Sans entreprise, ce lieu seulement."
            : "Toutes les bornes installées dans un lieu. Une carte valable partout est plus exposée à la copie."}
      </span>
    </label>
  );
}
