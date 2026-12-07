"use client";

import { PageEnErreur } from "@/components/PageEnErreur";

// Erreur à l'affichage d'une page : notre écran (en français, rechargement automatique après une mise en ligne) à
// la place de celui de Next.
export default function Erreur({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <PageEnErreur error={error} retry={retry} />;
}
