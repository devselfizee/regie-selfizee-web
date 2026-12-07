"use client";

import { useEffect, useState } from "react";

// Écran d'une page qui n'a pas pu s'afficher (app/error.tsx et app/global-error.tsx). Sans lui, Next montre son
// écran par défaut, en anglais et sans détail (« This page couldn't load », retour du 09/12/2026).
//
// Le cas le plus courant : une nouvelle version vient d'être installée pendant que l'onglet était ouvert. La page
// réclame alors des fichiers de l'ancienne version, qui n'existent plus sur le serveur. Il suffit de recharger :
// c'est fait tout seul, une fois (pas en boucle si l'erreur revient).
//
// Styles en ligne : l'écran sert aussi quand la mise en page racine elle-même a échoué, sans les styles de l'app.

const CLE = "regie:rechargee-apres-erreur";
const DELAI_MS = 60_000;

/** Fichier de la page introuvable ou illisible : l'onglet date d'avant la dernière mise en ligne. */
const estUnFichierManquant = (e: Error) =>
  /ChunkLoadError|Loading chunk|Failed to load chunk|Loading CSS chunk|dynamically imported module|Importing a module script failed|Failed to fetch RSC payload/i.test(
    `${e.name} ${e.message}`,
  );

export function PageEnErreur({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [rechargement, setRechargement] = useState(false);

  useEffect(() => {
    console.error(error);
    if (!estUnFichierManquant(error)) return;
    try {
      // Une seule fois par minute : si recharger ne suffit pas, on montre l'écran au lieu de tourner en rond
      if (Date.now() - Number(sessionStorage.getItem(CLE) || 0) < DELAI_MS) return;
      sessionStorage.setItem(CLE, String(Date.now()));
    } catch {
      return; // stockage indisponible : pas de rechargement automatique, les boutons restent
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- décidé ici : dépend du stockage du navigateur
    setRechargement(true);
    window.location.reload();
  }, [error]);

  const bouton = { padding: "9px 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", border: "1px solid #d1d5db", background: "#fff", color: "#111827" } as const;

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif", background: "#fff", color: "#111827" }}>
      <div style={{ maxWidth: 460 }}>
        {rechargement ? (
          <p style={{ fontSize: 15 }}>Une nouvelle version vient d&apos;être installée : la page se recharge…</p>
        ) : (
          <>
            <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 8px" }}>Cette page n&apos;a pas pu s&apos;afficher</h1>
            <p style={{ fontSize: 15, lineHeight: 1.5, margin: "0 0 20px", color: "#4b5563" }}>
              Rechargez la page : le plus souvent, cela suffit. Ce que vous aviez enregistré n&apos;est pas perdu.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => window.location.reload()} style={{ ...bouton, background: "#111827", color: "#fff", borderColor: "#111827" }}>
                Recharger la page
              </button>
              <button type="button" onClick={() => retry()} style={bouton}>
                Réessayer
              </button>
              <button type="button" onClick={() => window.history.back()} style={bouton}>
                Retour
              </button>
            </div>
            <details style={{ marginTop: 24, fontSize: 12, color: "#6b7280" }}>
              <summary style={{ cursor: "pointer" }}>Détail à transmettre si le problème revient</summary>
              <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: "8px 0 0", fontFamily: "ui-monospace, monospace" }}>
                {[error.name, error.message, error.digest ? `réf. ${error.digest}` : "", typeof window !== "undefined" ? window.location.pathname : ""].filter(Boolean).join("\n")}
              </pre>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
