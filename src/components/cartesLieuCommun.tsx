"use client";

// Éléments communs aux écrans des cartes du lieu (page Cartes du lieu, lots) : effets, origine des crédits, montants.

export type Effet = "DEBITE" | "OFFERT";
export const EFFETS: Record<Effet, string> = { DEBITE: "Débite un solde", OFFERT: "Tirages offerts" };

// Origine d'un crédit (avenant « gestion des cartes » du 07/12/2026, § 0 points 4 et 5) : seul « vendu » entre dans le CA
export type Origine = "VENDU" | "OFFERT" | "TEST";
export const ORIGINES: Record<Origine, string> = { VENDU: "Vendu", OFFERT: "Offert", TEST: "Test" };
const AIDE_ORIGINE = "« Vendu » entre dans le CA (facturé au lieu) ; « Offert » et « Test » n'y entrent pas.";

export function ChoixOrigine({ nom, valeur, onChange }: { nom: string; valeur: Origine | ""; onChange: (o: Origine) => void }) {
  return (
    <fieldset>
      <legend className="etiquette">Origine du crédit *</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {(Object.keys(ORIGINES) as Origine[]).map((o) => (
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
