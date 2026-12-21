"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErreurApi, MAX_COMPOSITIONS, type FicheEvenementLieu, type GabaritEvenement } from "@/lib/api";
import { PageGuard } from "@/lib/perms";
import { Chargement, Erreur } from "@/components/Etat";
import { nouvelId } from "@/lib/gabaritsEvenement";
import { StudioRegie, type CadreARouvrir, type Depart } from "@/studio/regie/StudioRegie";
import { ChoixCadreNouveau, ChoixDepartNouveau, ChoixFormatKit } from "@/studio/regie/ChoixFormatKit";
import { cheminDuRepere, repereCadre } from "@/studio/regie/CadresDuLieu";
import { useNavigationStudio } from "@/studio/regie/navigationStudio";
import { FORMATS_KIT } from "@/studio/regie/formatsKit";
import { cheminsEvenement } from "../../FicheEvenement";

/** `compositionId` « nouveau » : format ajouté depuis la fiche, choisi à l'étape 1 du studio. */
export function StudioLieu({ lieuId, compositionId, eid }: { lieuId: number; compositionId: string; eid?: number }) {
  return (
    <PageGuard perm="evenements.edit">
      <Chargeur lieuId={lieuId} compositionId={compositionId} eid={eid} />
    </PageGuard>
  );
}

/** Nom d'une composition : « Pola 1 pose », numéroté quand le gabarit revient (« Pola 1 pose · 2 »). */
const libelleDe = (gabarit: GabaritEvenement, rang: number, total: number) => (total > 1 ? `${FORMATS_KIT[gabarit].libelle} · ${rang}` : FORMATS_KIT[gabarit].libelle);

function Chargeur({ lieuId, compositionId, eid }: { lieuId: number; compositionId: string; eid?: number }) {
  const chemins = cheminsEvenement(lieuId, eid);
  const nouveau = compositionId === "nouveau";
  const cleFiche = ["evenement-lieu", lieuId, eid ?? "habituel"];
  // Comme le cadre : jamais relue en arrière-plan pendant qu'on dessine (une relecture en échec au retour sur l'onglet
  // remplaçait le studio par l'écran d'erreur, dessin perdu)
  const fiche = useQuery({ queryKey: cleFiche, queryFn: () => api<FicheEvenementLieu>(chemins.api), refetchOnWindowFocus: false, refetchOnReconnect: false });
  // Pas encore de cadre pour cette composition : on part de zéro
  const cadre = useQuery({
    queryKey: ["cadre-evenement", chemins.api, compositionId],
    queryFn: () =>
      api<CadreARouvrir>(`${chemins.api}/cadres/${compositionId}`).catch((e) => {
        if (e instanceof ErreurApi && e.status === 404) return null;
        throw e;
      }),
    enabled: !nouveau,
    // Relu à chaque ouverture (« Modifier le cadre » doit rouvrir le dernier enregistré), jamais en
    // arrière-plan pendant qu'on dessine : le studio garde son propre état
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const composition = fiche.data?.reglages.gabarits.choisis.find((c) => c.id === compositionId);
  const retour = (
    <Link href={chemins.page} className="bouton-second">← Fiche événement</Link>
  );
  // Une erreur n'efface le studio que s'il n'y a rien à montrer : avec une fiche déjà chargée, on continue
  if ((fiche.error && !fiche.data) || (!nouveau && cadre.error)) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-10">
        <Erreur erreur={fiche.error ?? cadre.error} />
        {retour}
      </div>
    );
  }
  if (!fiche.data || (!nouveau && cadre.data === undefined)) return <Chargement />;
  const nom = fiche.data.habituel ? fiche.data.reglages.lieu.nom : `${fiche.data.reglages.lieu.nom} · ${fiche.data.nom}`;
  if (nouveau) return <NouveauFormat lieuId={lieuId} fiche={fiche.data} nomLieu={nom} apiEvenement={chemins.api} pageRetour={chemins.page} cleFiche={cleFiche} />;
  if (!composition) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-10">
        <p className="text-sm text-ink-2">Ce format n&apos;est pas (ou plus) dans l&apos;événement : enregistrez la fiche avant d&apos;ouvrir le studio.</p>
        {retour}
      </div>
    );
  }
  const memes = fiche.data.reglages.gabarits.choisis.filter((c) => c.gabarit === composition.gabarit);

  return (
    <StudioRegie
      lieuId={lieuId}
      gabarit={composition.gabarit}
      nomLieu={nom}
      cadre={cadre.data ?? null}
      apiCadre={`${chemins.api}/cadres/${compositionId}`}
      pageRetour={chemins.page}
      libelle={libelleDe(composition.gabarit, memes.indexOf(composition) + 1, memes.length)}
    />
  );
}

const DEPARTS: Depart[] = ["vierge", "catalogue", "lieu"];

/**
 * « Ajouter un format » : étape 1 (modèle vierge, catalogue ou cadre du lieu), étape 2 (format du kit, ou le cadre
 * du lieu à reprendre), puis le studio à l'étape 3 (modèle). Les choix sont dans l'adresse (?depart=&format=&cadre=) :
 * le retour du navigateur revient à l'étape d'avant. Le format n'entre dans l'événement qu'au premier
 * enregistrement de son cadre : abandonner en route ne laisse pas de format vide dans la fiche.
 */
function NouveauFormat({ lieuId, fiche, nomLieu, apiEvenement, pageRetour, cleFiche }: {
  lieuId: number;
  fiche: FicheEvenementLieu;
  nomLieu: string;
  apiEvenement: string;
  pageRetour: string;
  cleFiche: unknown[];
}) {
  const router = useRouter();
  const client = useQueryClient();
  const nav = useNavigationStudio();
  const depart = DEPARTS.find((d) => d === nav.lire("depart")) ?? null;
  const formatUrl = nav.lire("format");
  const gabarit = formatUrl && formatUrl in FORMATS_KIT ? (formatUrl as GabaritEvenement) : null;
  // Départ « Cadre du lieu » : le cadre repris (son événement et sa composition), son dessin lu dans l'API
  const cheminModele = depart === "lieu" ? cheminDuRepere(lieuId, nav.lire("cadre")) : null;
  const modele = useQuery({
    queryKey: ["cadre-modele", cheminModele],
    queryFn: () => api<CadreARouvrir>(cheminModele!),
    enabled: Boolean(cheminModele),
    staleTime: Infinity,
  });
  const choisis = fiche.reglages.gabarits.choisis;
  const versDepart = () => nav.aller({ depart: null, format: null, cadre: null, etape: null });
  const versFormat = () => nav.aller({ format: null, cadre: null, etape: null });

  if (!depart) return <ChoixDepartNouveau nomLieu={nomLieu} onChoisir={(d) => nav.aller({ depart: d, format: null, cadre: null, etape: null })} onRetour={() => router.push(pageRetour)} />;
  if (depart === "lieu" && (!cheminModele || !gabarit)) {
    return (
      <ChoixCadreNouveau
        lieuId={lieuId}
        nomLieu={nomLieu}
        nbFormats={choisis.length}
        onChoisir={(c) => nav.aller({ format: c.gabarit, cadre: repereCadre(c), etape: null })}
        onRetour={versDepart}
      />
    );
  }
  if (!gabarit) return <ChoixFormatKit nomLieu={nomLieu} nbFormats={choisis.length} depart={depart} onChoisir={(g) => nav.aller({ format: g, etape: null })} onRetour={versDepart} />;
  if (depart === "lieu") {
    if (modele.error) return <div className="mx-auto max-w-xl space-y-4 p-10"><Erreur erreur={modele.error} /><button type="button" className="bouton-second" onClick={versFormat}>← Choisir un autre cadre</button></div>;
    if (!modele.data) return <Chargement />;
  }

  const memes = choisis.filter((c) => c.gabarit === gabarit).length + 1;
  // Ajout à la fin de l'écran de choix, sur la fiche relue (elle a pu changer depuis l'ouverture)
  const creerComposition = async () => {
    const actuelle = await api<FicheEvenementLieu>(apiEvenement);
    const liste = actuelle.reglages.gabarits.choisis;
    if (liste.length >= MAX_COMPOSITIONS) throw new Error(`${MAX_COMPOSITIONS} formats au plus sur l'écran de choix : retirez-en un dans la fiche.`);
    const id = nouvelId(gabarit, liste.map((c) => c.id));
    const reglages = { ...actuelle.reglages, gabarits: { ...actuelle.reglages.gabarits, choisis: [...liste, { id, gabarit }] } };
    const f = await api<FicheEvenementLieu>(apiEvenement, { method: "PUT", json: { reglages, ...(actuelle.habituel || !actuelle.nom ? {} : { nom: actuelle.nom }) } });
    client.setQueryData(cleFiche, f);
    client.invalidateQueries({ queryKey: ["cadres-evenement", apiEvenement] });
    return `${apiEvenement}/cadres/${id}`;
  };

  return (
    <StudioRegie
      key={`${depart}-${gabarit}-${cheminModele ?? ""}`}
      lieuId={lieuId}
      gabarit={gabarit}
      nomLieu={nomLieu}
      cadre={null}
      apiCadre={null}
      creerComposition={creerComposition}
      departInitial={depart}
      modele={depart === "lieu" && modele.data ? { gabarit, formatId: modele.data.formatId, gabaritStudioId: modele.data.gabaritStudioId, canvas: modele.data.canvas, dessin: modele.data.dessin } : null}
      onRetourFormat={versFormat}
      onRetourDepart={versDepart}
      pageRetour={pageRetour}
      libelle={libelleDe(gabarit, memes, memes)}
    />
  );
}
