"use client";

import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// SDK ticket-flow (comme selfizee-booth-ui) : remonte les erreurs du navigateur en tickets. Lancé ici, dans un fichier
// « use client », pour être dans le bundle du navigateur (depuis le layout, composant serveur, aucun écouteur ne
// s'installerait). Ce qui n'est pas un bug est écarté : voir src/lib/remonteeErreurs.ts.
import { lancerRemonteeErreurs } from "@/lib/remonteeErreurs";

lancerRemonteeErreurs();

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  const creer = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });
  if (typeof window === "undefined") return creer();
  browserQueryClient ??= creer();
  return browserQueryClient;
}

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>;
}
