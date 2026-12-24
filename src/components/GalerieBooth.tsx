"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, qs, type CreneauBoothGalerie, type PagePhotosBooth, type PhotoBooth } from "@/lib/api";
import { Chargement, Erreur, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { FlecheModale, LARGEUR_MODALE_LARGE, useGlissement } from "@/components/NavigationModale";
import { dateHeure, euros, nombre } from "@/lib/format";

// Galerie d'un créneau booth (docs/photos-booth-dans-regie.md de l'API) : un événement booth tourne sur une borne du
// lieu, mais ses photos restent chez Booth. L'API lit la liste chez Booth (bornes du lieu, période du créneau) ; les
// vignettes et les photos sont les adresses publiques de Booth, chargées directement, sans copie dans la Régie.

/** « 2026-12-05 20:00:00 » → « 05/12 20:00 » */
const court = (local: string) => `${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`;

/** Libellé d'un créneau booth dans le sélecteur de la galerie */
export function libelleCreneauBooth(c: CreneauBoothGalerie) {
  const quand = c.parDefaut
    ? "par défaut"
    : c.dateDebut === c.dateFin
      ? `le ${c.dateDebut.slice(8, 10)}/${c.dateDebut.slice(5, 7)}`
      : `du ${c.dateDebut.slice(8, 10)}/${c.dateDebut.slice(5, 7)} au ${c.dateFin.slice(8, 10)}/${c.dateFin.slice(5, 7)}`;
  return `${c.code}${c.nom ? ` · ${c.nom}` : ""} (booth, ${quand})`;
}

export function GalerieBooth({ lieuId, creneau, du, au }: { lieuId: number; creneau: CreneauBoothGalerie; du: string; au: string }) {
  const [page, setPage] = useState(1);
  const [ouverte, setOuverte] = useState<number | null>(null);
  const liste = useQuery({
    queryKey: ["medias-booth", lieuId, creneau.id, du, au, page],
    queryFn: () => api<PagePhotosBooth>(`/lieux/${lieuId}/medias/booth/${creneau.id}${qs({ du, au, page })}`),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false, // Booth en panne : on le dit tout de suite
  });
  const d = liste.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.parPage)) : 1;
  const photos = liste.isPlaceholderData ? [] : (d?.photos ?? []);
  const photo = ouverte !== null ? (photos[ouverte] ?? null) : null;

  return (
    <>
      {/* Mêmes chiffres que la galerie des événements Régie (retour du 24/12) : photos, séances payées, encaissé */}
      <p className="text-sm text-ink-2">
        Événement booth <span className="font-semibold text-ink">{creneau.code}</span>
        {creneau.nom && <> · {creneau.nom}</>}
        {d && (
          <>
            {" · "}
            <span className="font-semibold tabular text-ink">{nombre(d.total)}</span> photo{d.total > 1 ? "s" : ""}
            {d.ventes && (
              <>
                {" · "}
                <span className="font-semibold tabular text-ink">{nombre(d.ventes.seancesPayees)}</span> séance{d.ventes.seancesPayees > 1 ? "s" : ""} payée
                {d.ventes.seancesPayees > 1 ? "s" : ""} · <span className="font-semibold tabular text-ink">{euros(d.ventes.montantTtcCents)}</span> encaissés
                <span className="text-ink-muted"> (ventes acceptées de cet événement, hors cartes de test)</span>
              </>
            )}
            {d.bornes.length > 0 && <> · borne{d.bornes.length > 1 ? "s" : ""} {d.bornes.join(", ")}</>}
            {(d.du || d.au) && (
              <span className="text-ink-muted">
                {" "}
                ({d.du ? `du ${court(d.du)}` : "jusqu'au"} {d.au ? `${d.du ? "au " : ""}${court(d.au)}` : ""})
              </span>
            )}
          </>
        )}
      </p>

      {liste.error ? (
        <Erreur erreur={liste.error} />
      ) : !d ? (
        <Chargement />
      ) : d.photos.length === 0 ? (
        <Vide>
          {d.bornes.length === 0
            ? "Aucune borne n'était affectée à ce lieu sur cette période."
            : "Aucune photo chez Booth pour cet événement sur cette période."}
        </Vide>
      ) : (
        <>
          <ul className={`grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 ${liste.isPlaceholderData ? "opacity-60" : ""}`}>
            {d.photos.map((p, i) => (
              <li key={p.uuid ?? `${page}-${i}`}>
                <button
                  type="button"
                  onClick={() => setOuverte(i)}
                  className="group relative block w-full overflow-hidden rounded-md border border-line bg-surface-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  title={p.datePhoto ? dateHeure(p.datePhoto) : "Date inconnue"}
                >
                  <VignetteBooth p={p} />
                  <span className="absolute bottom-1 left-1 flex gap-1">
                    {p.video && <span className="rounded bg-ink/70 px-1.5 py-0.5 text-[0.65rem] font-medium text-white">Vidéo</span>}
                    {p.test && <span className="rounded bg-warn-bg px-1.5 py-0.5 text-[0.65rem] font-medium text-warn-ink">test</span>}
                  </span>
                  {p.vendue && <span className="absolute top-1 right-1 rounded bg-ok-bg px-1.5 py-0.5 text-[0.65rem] font-semibold text-ok-ink">Vendue</span>}
                </button>
                <p className="mt-1 truncate text-xs text-ink-muted">
                  {p.datePhoto ? dateHeure(p.datePhoto) : "Date inconnue"}
                  {p.borne && <> · {p.borne}</>}
                </p>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="bouton-second" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                ← Précédentes
              </button>
              <span className="text-ink-2">
                Page {page} / {pages} · {nombre(d.total)} photos
              </span>
              <button type="button" className="bouton-second" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Suivantes →
              </button>
            </div>
          )}
        </>
      )}

      {photo && (
        <DetailPhotoBooth
          p={photo}
          onFermer={() => setOuverte(null)}
          precedent={ouverte! > 0 ? () => setOuverte(ouverte! - 1) : undefined}
          suivant={ouverte! < photos.length - 1 ? () => setOuverte(ouverte! + 1) : undefined}
          position={d ? `${(page - 1) * d.parPage + ouverte! + 1} / ${nombre(d.total)}` : undefined}
        />
      )}
    </>
  );
}

function VignetteBooth({ p }: { p: PhotoBooth }) {
  const [echec, setEchec] = useState(false);
  if (p.urlVignette && !echec) {
    // eslint-disable-next-line @next/next/no-img-element -- vignette publique chez Booth
    return <img src={p.urlVignette} alt="" loading="lazy" onError={() => setEchec(true)} className="aspect-square w-full object-cover transition group-hover:scale-105" />;
  }
  return (
    <span className="flex aspect-square w-full flex-col items-center justify-center gap-1 text-ink-muted">
      <span aria-hidden className="text-3xl">{p.video ? "▶" : "🖼"}</span>
      <span className="px-2 text-center text-[0.7rem]">Vignette indisponible chez Booth</span>
    </span>
  );
}

/** Une photo booth en grand ; ← → du clavier, flèches sur les côtés ou glissement du doigt pour passer à la voisine sur la page */
function DetailPhotoBooth({ p, onFermer, precedent, suivant, position }: { p: PhotoBooth; onFermer: () => void; precedent?: () => void; suivant?: () => void; position?: string }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as HTMLElement | null)?.tagName === "VIDEO") return;
      if (e.key === "ArrowLeft" && precedent) {
        e.preventDefault();
        precedent();
      } else if (e.key === "ArrowRight" && suivant) {
        e.preventDefault();
        suivant();
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [precedent, suivant]);

  // Sur téléphone : glisser le doigt pour passer à la photo voisine (retour du 11/12)
  const glisser = useGlissement(precedent, suivant);

  const source = p.urlPhoto ?? p.urlVignette;
  return (
    <Modale titre={`Photo chez Booth${position ? ` · ${position}` : ""}`} ouverte onFermer={onFermer} large>
      {/* Flèches à mi-hauteur de l'écran, comme la fiche d'un média : plus de boutons en bas à aller chercher */}
      {precedent && <FlecheModale sens="precedent" onClick={precedent} largeur={LARGEUR_MODALE_LARGE} libelle="Photo précédente (←)" />}
      {suivant && <FlecheModale sens="suivant" onClick={suivant} largeur={LARGEUR_MODALE_LARGE} libelle="Photo suivante (→)" />}
      <div className="-m-4" {...glisser}>
        <div className="flex min-h-40 items-center justify-center bg-[#1c1630] p-4">
          {source && p.video ? (
            <video src={source} controls playsInline className="max-h-[60vh] w-auto rounded shadow-lg" />
          ) : source ? (
            // eslint-disable-next-line @next/next/no-img-element -- photo publique chez Booth
            <img src={source} alt="Photo de la séance" className="max-h-[60vh] w-auto rounded shadow-lg" />
          ) : (
            <p className="text-sm text-white/70">Photo indisponible chez Booth.</p>
          )}
        </div>
        <div className="space-y-3 p-5 text-sm">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
            <div>
              <dt className="text-xs text-ink-muted">Prise le</dt>
              <dd>{p.datePhoto ? dateHeure(p.datePhoto) : "Date inconnue"}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Borne</dt>
              <dd>{p.borne ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Tirages</dt>
              <dd>{p.nbTirages ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Vente</dt>
              <dd>{p.vendue ? "Vendue" : p.uuid ? "Pas de vente reliée" : "Pas de lien possible (photo sans identifiant)"}</dd>
            </div>
          </dl>
          {p.lienBooth && (
            <p>
              <a href={p.lienBooth} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                Voir chez Booth ↗
              </a>
              <span className="block text-xs text-ink-muted">Sa première ouverture compte un scan dans les statistiques de Booth.</span>
            </p>
          )}
          {(precedent || suivant) && (
            <p className="text-xs text-ink-muted">
              <span className="hidden sm:inline">Photo voisine : flèches sur les côtés ou ← → du clavier</span>
              <span className="sm:hidden">Glissez pour passer à la photo voisine</span>
            </p>
          )}
        </div>
      </div>
    </Modale>
  );
}
