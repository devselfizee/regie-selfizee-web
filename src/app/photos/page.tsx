"use client";

import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, libelleTypeMedia, qs, type PageMedias } from "@/lib/api";
import { euros, jour, nombre } from "@/lib/format";
import { PageGuard } from "@/lib/perms";
import { EnTete } from "@/components/Etat";
import { FiltresPage, useFiltresPage } from "@/components/FiltresPage";
import { FiltreImpression, GrilleMedias, PAR_PAGE } from "@/components/GalerieMedias";
import { GalerieBooth, libelleCreneauBooth } from "@/components/GalerieBooth";

// Page « Photos » du menu (retour du 13/11) : les dernières photos et vidéos de toutes les bornes, tous lieux confondus,
// avec les filtres habituels (parc, lieu, période) et ceux de la galerie (type, ventes, impression, séances de test). Les lieux
// visibles suivent les droits : tous, ceux du commercial, ou le lieu du partenaire. Un clic sur le lieu ouvre ses photos.
// Les photos des événements de la Régie sont lues dans la Régie ; celles des événements booth restent chez Booth et se
// lisent là-bas, un événement à la fois. Retour du 24/12 (« on n'arrive pas à voir ce qui est lu ») : un lieu en booth
// donnait une page vide sans explication. La page dit donc ce qu'elle montre, propose les événements booth de la période,
// et affiche leurs photos sur place ; pour un lieu sans photo de la Régie, son événement booth s'affiche de lui-même.

type CreneauAnnonce = NonNullable<PageMedias["booth"]>[number];

/** Événements booth proposés quand aucun lieu n'est choisi (au-delà : « choisissez un lieu ») */
const BOOTH_TOUS_LIEUX_MAX = 6;

/**
 * Ce que la page affiche : les photos des événements de la Régie, ou celles d'un événement booth des lieux affichés
 * sur la période (lues chez Booth au moment du choix). Le bouton enfoncé dit ce qui est lu.
 */
type Ventes = { seancesPayees: number; montantTtcCents: number };

const seances = (n: number) => `${nombre(n)} séance${n > 1 ? "s" : ""} payée${n > 1 ? "s" : ""}`;

function ChoixSource({ creneaux, total, unLieu, choisi, choisir, ventesRegie, ventesBooth }: {
  creneaux: CreneauAnnonce[];
  total: number;
  unLieu: boolean;
  choisi: CreneauAnnonce | null;
  choisir: (c: CreneauAnnonce | null) => void;
  ventesRegie?: Ventes;
  ventesBooth?: Ventes;
}) {
  const montres = unLieu ? creneaux : creneaux.slice(0, BOOTH_TOUS_LIEUX_MAX);
  const autres = total - montres.length;
  const bouton = (actif: boolean) =>
    `rounded-md border px-2.5 py-1 font-medium ${actif ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-ink hover:border-accent hover:text-accent"}`;
  return (
    <div className="rounded-md border border-line bg-surface-2 px-3 py-2.5 text-sm">
      <p>
        <strong className="font-semibold">
          {unLieu ? (total > 1 ? `Ce lieu a ${total} événements booth` : "Ce lieu a un événement booth") : total > 1 ? `${total} événements booth` : "Un événement booth"} sur cette période.
        </strong>{" "}
        Choisissez les photos à afficher :
      </p>
      {/* Téléphone : une liste déroulante, sur une ligne (les boutons y prenaient plus d'un demi-écran avant la première
          photo) ; sa valeur dit ce qui est lu. Écrans plus larges : les boutons. */}
      <select
        id="photos-source"
        aria-label="Photos affichées"
        className="champ mt-2 sm:hidden"
        value={choisi ? String(choisi.id) : ""}
        onChange={(e) => choisir(montres.find((c) => String(c.id) === e.target.value) ?? null)}
      >
        <option value="">Événements Régie</option>
        {/* Événement affiché mais pas dans les premiers proposés : il reste dans la liste */}
        {(choisi && !montres.some((c) => c.id === choisi.id) ? [choisi, ...montres] : montres).map((c) => (
          <option key={c.id} value={c.id}>
            {!unLieu && `${c.lieu.enseigne} · `}
            {libelleCreneauBooth(c)}
          </option>
        ))}
      </select>
      <div role="group" aria-label="Photos affichées" className="mt-2 hidden flex-wrap gap-2 sm:flex">
        <button type="button" aria-pressed={!choisi} className={bouton(!choisi)} onClick={() => choisir(null)}>
          Événements Régie
        </button>
        {montres.map((c) => (
          <button key={c.id} type="button" aria-pressed={choisi?.id === c.id} className={bouton(choisi?.id === c.id)} onClick={() => choisir(c)}>
            {!unLieu && `${c.lieu.enseigne} · `}
            {libelleCreneauBooth(c)}
          </button>
        ))}
      </div>
      {autres > 0 && <p className="mt-2 text-xs text-ink-muted">Et {autres} autre{autres > 1 ? "s" : ""} : choisissez un lieu pour les voir.</p>}
      {/* Chaque vue ne donne que ses chiffres : le total des deux se lit ici, quel que soit le bouton enfoncé */}
      {ventesRegie && ventesBooth && (
        <p className="mt-2 border-t border-line pt-2 text-xs text-ink-2">
          Total de la période : <span className="font-semibold tabular text-ink">{seances(ventesRegie.seancesPayees + ventesBooth.seancesPayees)}</span> ·{" "}
          <span className="font-semibold tabular text-ink">{euros(ventesRegie.montantTtcCents + ventesBooth.montantTtcCents)}</span> encaissés{" "}
          <span className="text-ink-muted">
            (événements Régie : {seances(ventesRegie.seancesPayees)}, {euros(ventesRegie.montantTtcCents)} · événements booth : {seances(ventesBooth.seancesPayees)},{" "}
            {euros(ventesBooth.montantTtcCents)})
          </span>
        </p>
      )}
    </div>
  );
}

export default function PagePhotos() {
  return (
    <PageGuard perm="medias.view">
      <Photos />
    </PageGuard>
  );
}

function Photos() {
  const f = useFiltresPage("7j");
  const [type, setType] = useState("");
  const [vente, setVente] = useState("");
  const [impression, setImpression] = useState("");
  const [tests, setTests] = useState(false);
  const [page, setPage] = useState(1);
  // Ce qui est affiché : « regie », l'id d'un événement booth, ou null tant que rien n'a été choisi (voir `creneau`)
  const [source, setSource] = useState<"regie" | number | null>(null);
  const filtres = { du: f.du, au: f.au, parc: f.parc, lieuId: f.lieuId, type, vente, impression, tests: tests ? "1" : "", page, parPage: PAR_PAGE };
  const liste = useQuery({
    queryKey: ["photos", filtres],
    queryFn: () => api<PageMedias>(`/medias${qs(filtres)}`),
    placeholderData: keepPreviousData,
  });
  const booth = liste.data?.booth ?? [];
  // Rien de choisi, un lieu sans aucune photo de la Régie sur la période : son événement booth s'affiche de lui-même
  // (le créneau programmé plutôt que le booth par défaut), au lieu d'une page vide
  const sansFiltre = !type && !vente && !impression && !tests;
  const deLuiMeme = f.lieuId && liste.data && !liste.isPlaceholderData && liste.data.total === 0 && sansFiltre ? (booth.find((b) => !b.parDefaut) ?? booth[0] ?? null) : null;
  const creneau = source === null ? deLuiMeme : source === "regie" ? null : (booth.find((b) => b.id === source) ?? null);

  // Tout changement de filtre repart de la première page
  const changer = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  // Parc, lieu ou période changés : le choix de ce qui est affiché ne vaut plus
  const filtresPage = {
    ...f,
    set: (m: Parameters<typeof f.set>[0]) => {
      setSource(null);
      changer(f.set)(m);
    },
  };
  const periode = f.du === f.au ? `le ${jour(f.du)}` : `du ${jour(f.du)} au ${jour(f.au)}`;

  return (
    <>
      <EnTete
        titre="Photos"
        sousTitre={`${creneau ? `Photos de l'événement booth ${creneau.code}${f.lieuId ? "" : ` · ${creneau.lieu.enseigne}`}` : "Photos des événements Régie"} · ${periode}${liste.isFetching ? " · mise à jour…" : ""}`}
        actions={<FiltresPage f={filtresPage} prefixe="photos" />}
      />
      <div className="space-y-4">
        {/* Filtres des photos de la Régie : sans objet pour un événement booth, dont la liste vient de Booth */}
        {!creneau && (
          <div className="flex flex-wrap items-end justify-end gap-3">
            <label className="block w-48">
              <span className="etiquette">Type</span>
              <select id="photos-type" className="champ" value={type} onChange={(e) => changer(setType)(e.target.value)}>
                <option value="">Tous</option>
                {(liste.data?.types ?? []).map((t) => (
                  <option key={t} value={t}>
                    {libelleTypeMedia(t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block w-48">
              <span className="etiquette">Ventes</span>
              <select id="photos-vente" className="champ" value={vente} onChange={(e) => changer(setVente)(e.target.value)}>
                <option value="">Toutes les séances</option>
                <option value="payee">Séances payées</option>
                <option value="sans">Sans vente</option>
              </select>
            </label>
            <FiltreImpression id="photos-impression" valeur={impression} changer={changer(setImpression)} />
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input id="photos-tests" type="checkbox" checked={tests} onChange={(e) => changer(setTests)(e.target.checked)} />
              Montrer les séances de test
            </label>
          </div>
        )}
        {booth.length > 0 && (
          <ChoixSource
            creneaux={booth}
            total={liste.data?.boothTotal ?? booth.length}
            unLieu={!!f.lieuId}
            choisi={creneau}
            ventesRegie={liste.data?.ventes}
            ventesBooth={liste.data?.ventesBooth}
            choisir={(c) => {
              setSource(c ? c.id : "regie");
              setPage(1);
            }}
          />
        )}
        {creneau ? (
          <>
            {/* Nouvelle clé à chaque événement ou période : la galerie booth repart de la première page */}
            <GalerieBooth key={`${creneau.id}|${f.du}|${f.au}`} lieuId={creneau.lieu.id} creneau={creneau} du={f.du} au={f.au} />
            <p className="text-right text-xs">
              <Link href={`/lieux/${creneau.lieu.id}?onglet=photos&evenement=booth:${creneau.id}`} className="text-accent hover:underline">
                Ouvrir cette galerie dans la fiche de {creneau.lieu.enseigne} →
              </Link>
            </p>
          </>
        ) : (
          <GrilleMedias
            liste={liste}
            page={page}
            setPage={setPage}
            avecLieu
            voirManquants={impression === "manquants" ? undefined : () => changer(setImpression)("manquants")}
            vide={
              booth.length > 0
                ? "Aucune photo d'événement Régie sur cette période avec ces filtres. Pour voir les photos d'un événement booth, choisissez-le ci-dessus."
                : "Aucune photo d'événement Régie sur cette période avec ces filtres. Les photos arrivent quelques minutes après chaque séance sur la borne."
            }
          />
        )}
      </div>
    </>
  );
}
