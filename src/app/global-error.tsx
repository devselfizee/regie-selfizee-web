"use client";

import { PageEnErreur } from "@/components/PageEnErreur";

// Erreur dans la mise en page racine elle-même : cet écran la remplace, avec son propre document.
export default function ErreurGlobale({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="fr">
      <body style={{ margin: 0 }}>
        <title>Régie Selfizee</title>
        <PageEnErreur error={error} retry={retry} />
      </body>
    </html>
  );
}
