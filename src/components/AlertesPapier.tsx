"use client";

import Link from "next/link";
import { dateHeure, depuis, nombre } from "@/lib/format";
import { estCompteClient } from "@/lib/auth";
import { useDroits } from "@/lib/perms";
import { parcBorne, useSupervision } from "./Supervision";

// Alertes papier sur le tableau de bord (demande du 21/12/2026) : dès qu'une borne passe dans le rouge de l'État papier
// (moins de 100 tirages, voir tonPapier), elle s'affiche en haut de l'accueil. Rien quand tout va bien.
// Jamais sur la Régie des clients, ni connecté à la place d'un client (retour du 22/12) : c'est une alerte pour Selfizee.

const SEUIL_ROUGE = 100;
const SEUIL_CRITIQUE = 50;
const AFFICHEES = 8;

/** Encart des bornes dont le papier est dans le rouge, limité au parc ou au lieu choisis sur le tableau de bord */
export function AlertesPapier({ parc, lieuId }: { parc?: string; lieuId?: string }) {
  const a = useDroits();
  // Données du Monitoring live (GET /supervision, droit supervision.view) : pas d'encart sans ce droit
  if (estCompteClient() || !a("supervision.view")) return null;
  return <Encart parc={parc} lieuId={lieuId} lienPapier={a("pages.papier.view")} />;
}

function Encart({ parc, lieuId, lienPapier }: { parc?: string; lieuId?: string; lienPapier: boolean }) {
  const { data } = useSupervision();
  if (!data) return null;

  const maintenant = new Date(data.maintenant).getTime();
  const rouges = data.bornes
    .filter((b) => b.lieu && b.papier !== null && b.papier.restant < SEUIL_ROUGE)
    .filter((b) => (lieuId ? String(b.lieu!.id) === lieuId : !parc || parcBorne(b) === parc))
    .sort((x, y) => x.papier!.restant - y.papier!.restant || x.identifiant.localeCompare(y.identifiant));
  if (!rouges.length) return null;

  const autres = rouges.length - AFFICHEES;
  return (
    <section role="alert" className="rounded-lg border border-bad/40 bg-crit-bg px-4 py-3 text-crit-ink">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">
          <span aria-hidden>■ </span>
          Papier bientôt épuisé : {nombre(rouges.length)} borne{rouges.length > 1 ? "s" : ""} sous {SEUIL_ROUGE} tirages
        </h2>
        {lienPapier && (
          <Link href="/papier" className="text-sm underline">
            Voir l&apos;état papier
          </Link>
        )}
      </div>
      <ul className="tabular divide-y divide-bad/20 text-sm">
        {rouges.slice(0, AFFICHEES).map((b) => {
          // Relevé de plus de 2 jours : le niveau a pu changer depuis (comme l'État papier)
          const ancien = maintenant - new Date(b.papier!.le).getTime() > 2 * 86_400_000;
          return (
            <li key={b.borneId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
              <span>
                <Link href={`/lieux/${b.lieu!.id}`} className="font-medium hover:underline">
                  {b.lieu!.enseigne}
                </Link>
                <span className="opacity-80">
                  {" "}
                  · {b.identifiant}
                  {b.lieu!.ville && ` · ${b.lieu!.ville}`} · papier changé par {b.lieu!.papierSurPlace ? "le lieu" : "Selfizee"}
                </span>
              </span>
              <span className="whitespace-nowrap">
                <strong className={b.papier!.restant < SEUIL_CRITIQUE ? "text-base" : ""}>{nombre(b.papier!.restant)} tirages</strong>
                <span className="opacity-80" title={dateHeure(b.papier!.le)}>
                  {" "}
                  · relevé {depuis(b.papier!.le)}
                  {ancien && " (ancien)"}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {autres > 0 && (
        <p className="mt-1 text-sm">
          … et {nombre(autres)} autre{autres > 1 ? "s" : ""}
          {lienPapier && (
            <>
              {" "}
              (
              <Link href="/papier" className="underline">
                État papier
              </Link>
              )
            </>
          )}
          .
        </p>
      )}
    </section>
  );
}
