import type { GabaritEvenement } from "@/lib/api";
import type { RestrictionStudio } from "@/studio/lib/restrictionStudio";

// Formats du studio permis pour chaque gabarit du kit nightlife (même table que l'API,
// regie-selfizee-api src/config-evenement/cadres.ts, qui refuse tout autre format à l'enregistrement).
// Tous en 10x15 portrait (1240×1844), sauf la photo paysage (1844×1240). La bandelette se dessine sur la page entière : la bande et la carte
// souvenir (miniatures, QR, code de séance) ; les deux cartes à QR de la « photo + deux cartes » viennent
// du kit. `qrObligatoire` : le QR du kit est recouvert par le dessin, le cadre doit poser le sien.
export const FORMATS_KIT: Record<GabaritEvenement, RestrictionStudio & { libelle: string; note?: string; qrObligatoire?: boolean }> = {
  bandelette: {
    libelle: "Bandelette 4 poses",
    formats: [{ id: "bandelette-carte", gabarits: ["bc-4"] }],
    poses: 4,
    qrObligatoire: true,
    note: "Vous dessinez la page entière : la bande à gauche, la carte souvenir à droite (miniatures des photos, QR code, code photo).",
  },
  "bandelette-couchee": {
    libelle: "Bandelette couchée 4 poses",
    formats: [{ id: "bandelette-carte", gabarits: ["bcc-4"] }],
    poses: 4,
    qrObligatoire: true,
    catalogue: false,
    note: "Vous dessinez la page entière. La bande de gauche se lit couchée (tournez la page d'un quart de tour vers la droite) : textes et logos de la bande à poser tournés. La carte souvenir à droite est la même que pour la bandelette, sauf ses miniatures : couchées comme les photos de la bande (leurs numéros sont écrits couchés), dans le même ordre.",
  },
  pola: { libelle: "Pola 1 pose", formats: [{ id: "polaroid" }, { id: "carte-postale-portrait" }], poses: 1 },
  planche: { libelle: "Planche 4 poses", formats: [{ id: "polaroid-multishoot", gabarits: ["polm-4"] }], poses: 4 },
  paysage: { libelle: "Photo 10x15 paysage", formats: [{ id: "carte-postale-paysage" }], poses: 1 },
  carte: {
    libelle: "Photo 10x15 + deux cartes à QR",
    formats: [{ id: "polaroid" }, { id: "carte-postale-portrait" }],
    poses: 1,
    note: "Vous dessinez la photo 10x15. Les deux cartes à QR de part et d'autre restent celles du kit.",
  },
};
