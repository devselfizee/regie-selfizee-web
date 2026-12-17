"use client";

import { useState } from "react";

/**
 * Vignette d'une vente (liste des paiements, dernières ventes) : la photo de la séance, sinon une case vide avec la
 * raison au survol. Une vignette chez Booth (événement booth) peut répondre 404 : on revient alors à la case « ? »,
 * avec la raison envoyée par l'API (« Photo pas trouvée chez Booth »).
 */
export function VignetteVente({ photoUrl, raison }: { photoUrl: string | null; raison?: string | null }) {
  // Adresse qui n'a pas pu se charger : une autre adresse (nouvelle page de la liste) retente
  const [echec, setEchec] = useState<string | null>(null);
  if (photoUrl && echec !== photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- vignette en data URL, ou externe (Booth)
    return <img src={photoUrl} alt="" loading="lazy" onError={() => setEchec(photoUrl)} className="h-10 w-10 rounded object-cover" />;
  }
  return (
    <span
      className="flex h-10 w-10 items-center justify-center rounded bg-surface-2 text-xs text-ink-muted"
      title={raison ?? undefined}
      aria-label={raison ?? undefined}
    >
      {raison ? "?" : ""}
    </span>
  );
}
