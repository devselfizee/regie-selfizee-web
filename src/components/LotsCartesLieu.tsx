"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErreurApi, telecharger, type LieuListe } from "@/lib/api";
import { euros, jour, nombre } from "@/lib/format";
import { Gate } from "@/lib/perms";
import { Chargement, Erreur, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { ChoixLieu } from "@/components/ChoixLieu";
import { centimes, ChampValidite, ChampZone, ChoixOrigine, EFFETS, lireValidite, ORIGINES, saisieEuros, texteDuree, type Effet, type Origine, type UniteValidite, type Validite, type Zone, ZONES } from "@/components/cartesLieuCommun";

// Lots de cartes du lieu (avenant « gestion des cartes » du 07/12/2026, § 2) : cartes commandées et imprimées ensemble.
// Un lot porte les réglages communs (effet, solde de départ et son origine, plafonds, validité), recopiés sur chaque
// carte à son entrée. Les cartes entrent par le lecteur USB, à la main ou par le fichier CSV de l'imprimeur, en stock
// (refusées par toutes les bornes) ou directement à un lieu.

export interface Lot {
  id: number;
  nom: string;
  effet: Effet;
  soldeInitialCents: number;
  origineSolde: Origine | null;
  /** Mode F : tirages du forfait de chaque carte, et prix d'un forfait vendu */
  tiragesForfait: number | null;
  prixForfaitCents: number | null;
  plafondJourCents: number | null;
  plafondJourTirages: number | null;
  plafondJourUtilisations: number | null;
  expireLe: string | null;
  validite: Validite | null;
  /** Mode B : cartes à activer par le lieu, le solde de départ étant leur valeur prévue */
  activationRequise: boolean;
  zone: Zone;
  notes: string | null;
  creeLe: string;
  cartes: { total: number; stock: number; auLieu: number; desactivees: number };
}

const pluriel = (n: number, mot: string) => `${nombre(n)} ${mot}${n > 1 ? "s" : ""}`;

/** « 20,00 € de départ (vendu) · 4 utilisations par nuit · jusqu'au 31/12/2027 » */
function reglages(l: Lot) {
  return [
    l.activationRequise ? "à activer par le lieu" : null,
    l.effet === "DEBITE" ? (l.soldeInitialCents ? `${euros(l.soldeInitialCents)} ${l.activationRequise ? "à l'activation" : "de départ"}${l.origineSolde ? ` (${ORIGINES[l.origineSolde].toLowerCase()})` : ""}` : "sans crédit de départ") : null,
    l.effet === "OFFERT" && l.tiragesForfait
      ? `forfait de ${pluriel(l.tiragesForfait, "tirage")}${l.origineSolde ? ` (${ORIGINES[l.origineSolde].toLowerCase()}${l.origineSolde === "VENDU" && l.prixForfaitCents != null ? ` ${euros(l.prixForfaitCents)}` : ""})` : ""}`
      : null,
    l.plafondJourCents != null ? `${euros(l.plafondJourCents)} par nuit` : null,
    l.plafondJourTirages != null ? `${pluriel(l.plafondJourTirages, "tirage")} par nuit` : null,
    l.plafondJourUtilisations != null ? `${pluriel(l.plafondJourUtilisations, "utilisation")} par nuit` : null,
    l.expireLe ? `jusqu'au ${jour(l.expireLe)}` : null,
    l.validite ? `valable ${texteDuree(l.validite)}` : null,
    l.zone !== "LIEU" ? ZONES[l.zone].toLowerCase() : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function LotsCartesLieu({ lieux, onVoirCartes }: { lieux: LieuListe[]; onVoirCartes: (lotId: number) => void }) {
  const [formulaire, setFormulaire] = useState<{ lot?: Lot } | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const { data, error, isPending } = useQuery({ queryKey: ["cartes-lieu", "lots"], queryFn: () => api<Lot[]>("/cartes-lieu/lots") });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          Un lot = une série de cartes commandées et imprimées ensemble. Ses réglages sont recopiés sur chaque carte à son entrée.
        </p>
        <Gate perm="cartes_lieu.edit">
          <button type="button" className="bouton" onClick={() => setFormulaire({})}>Nouveau lot</button>
        </Gate>
      </div>
      {error && <Erreur erreur={error} />}
      {isPending && !error && <Chargement />}
      {data && !data.length && <Vide>Aucun lot. « Nouveau lot » pour préparer une série de cartes.</Vide>}
      {data && data.length > 0 && (
        <div className="carte overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="px-4 py-3 font-medium">Lot</th>
                <th className="px-4 py-3 font-medium">Réglages</th>
                <th className="px-4 py-3 text-right font-medium">Cartes</th>
                <th className="px-4 py-3 text-right font-medium">En stock</th>
                <th className="px-4 py-3 text-right font-medium">À un lieu</th>
                <th className="px-4 py-3 text-right font-medium">Désactivées</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {data.map((l) => (
                <tr
                  key={l.id}
                  className="cursor-pointer border-t border-line hover:bg-surface-2"
                  onClick={() => setDetail(l.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setDetail(l.id)}
                  aria-label={`Lot ${l.nom}`}
                >
                  <td className="px-4 py-2.5">{l.nom}<span className="block text-xs text-ink-muted">créé le {jour(l.creeLe)}</span></td>
                  <td className="px-4 py-2.5 text-ink-2">{EFFETS[l.effet]}<span className="block text-xs">{reglages(l)}</span></td>
                  <td className="px-4 py-2.5 text-right">{nombre(l.cartes.total)}</td>
                  <td className="px-4 py-2.5 text-right">{nombre(l.cartes.stock)}</td>
                  <td className="px-4 py-2.5 text-right">{nombre(l.cartes.auLieu)}</td>
                  <td className="px-4 py-2.5 text-right">{nombre(l.cartes.desactivees)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modale titre={formulaire?.lot ? "Modifier le lot" : "Nouveau lot"} ouverte={formulaire !== null} onFermer={() => setFormulaire(null)}>
        {formulaire && (
          <FormulaireLot
            lot={formulaire.lot}
            onFini={(id) => {
              setFormulaire(null);
              setDetail(id);
            }}
          />
        )}
      </Modale>
      <Modale titre="Lot de cartes" large ouverte={detail !== null && formulaire === null} onFermer={() => setDetail(null)}>
        {detail !== null && <DetailLot id={detail} lieux={lieux} onModifier={(lot) => setFormulaire({ lot })} onVoirCartes={onVoirCartes} />}
      </Modale>
    </>
  );
}

function FormulaireLot({ lot, onFini }: { lot?: Lot; onFini: (id: number) => void }) {
  const client = useQueryClient();
  const [nom, setNom] = useState(lot?.nom ?? "");
  const [effet, setEffet] = useState<Effet>(lot?.effet ?? "DEBITE");
  const [solde, setSolde] = useState(lot?.soldeInitialCents ? saisieEuros(lot.soldeInitialCents) : "");
  const [origine, setOrigine] = useState<Origine | "">(lot?.origineSolde ?? "");
  const [plafondEuros, setPlafondEuros] = useState(saisieEuros(lot?.plafondJourCents ?? null));
  const [plafondTirages, setPlafondTirages] = useState(lot?.plafondJourTirages != null ? String(lot.plafondJourTirages) : "");
  const [plafondUtilisations, setPlafondUtilisations] = useState(lot?.plafondJourUtilisations != null ? String(lot.plafondJourUtilisations) : "");
  const [expireLe, setExpireLe] = useState(lot?.expireLe ?? "");
  const [duree, setDuree] = useState(lot?.validite ? String(lot.validite.duree) : "");
  const [unite, setUnite] = useState<UniteValidite>(lot?.validite?.unite ?? "MOIS");
  const [notes, setNotes] = useState(lot?.notes ?? "");
  const [aActiver, setAActiver] = useState(lot?.activationRequise ?? false);
  const [zone, setZone] = useState<Zone>(lot?.zone ?? "LIEU");
  // Mode F : forfait de tirages de chaque carte, et prix s'il est vendu
  const [forfait, setForfait] = useState(lot?.tiragesForfait ? String(lot.tiragesForfait) : "");
  const [prixForfait, setPrixForfait] = useState(lot?.prixForfaitCents != null ? saisieEuros(lot.prixForfaitCents) : "");
  const [erreurSaisie, setErreurSaisie] = useState<string | null>(null);
  const enregistrer = useMutation({
    mutationFn: (corps: Record<string, unknown>) =>
      lot ? api<Lot>(`/cartes-lieu/lots/${lot.id}`, { method: "PATCH", json: corps }) : api<Lot>("/cartes-lieu/lots", { method: "POST", json: corps }),
    onSuccess: (l) => {
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      onFini(l.id);
    },
  });
  const soldeCents = effet === "DEBITE" && solde.trim() ? centimes(solde) : 0;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const plafondCents = effet === "DEBITE" && plafondEuros.trim() ? centimes(plafondEuros) : null;
        if (soldeCents === null || soldeCents < 0 || (effet === "DEBITE" && plafondEuros.trim() && !plafondCents)) return setErreurSaisie("Montant invalide : saisissez par exemple 20 ou 6,50.");
        if (soldeCents && !origine) return setErreurSaisie("Indiquez l'origine du solde de départ : vendu, offert ou test.");
        const tiragesForfait = effet === "OFFERT" && forfait.trim() ? Number(forfait) : null;
        if (tiragesForfait != null && (!Number.isInteger(tiragesForfait) || tiragesForfait < 1)) return setErreurSaisie("Forfait invalide : un nombre de tirages, 1 ou plus.");
        if (tiragesForfait && !origine) return setErreurSaisie("Indiquez l'origine du forfait : vendu, offert ou test.");
        const prixForfaitCents = tiragesForfait && origine === "VENDU" ? centimes(prixForfait) : null;
        if (tiragesForfait && origine === "VENDU" && prixForfaitCents == null) return setErreurSaisie("Indiquez le prix d'un forfait vendu, par exemple 15 : il entre dans le CA.");
        const validite = lireValidite(duree, unite);
        if (validite === "invalide") return setErreurSaisie("Durée de validité invalide : 1 à 120 mois, ou 1 à 3 650 nuits.");
        setErreurSaisie(null);
        enregistrer.mutate({
          nom: nom.trim(),
          effet,
          soldeInitialCents: soldeCents,
          origineSolde: soldeCents || (effet === "OFFERT" && forfait.trim()) ? origine : null,
          tiragesForfait: effet === "OFFERT" && forfait.trim() ? Number(forfait) : null,
          prixForfaitCents: effet === "OFFERT" && forfait.trim() && origine === "VENDU" ? centimes(prixForfait) : null,
          plafondJourCents: plafondCents,
          plafondJourTirages: effet === "OFFERT" && plafondTirages ? Number(plafondTirages) : null,
          plafondJourUtilisations: plafondUtilisations ? Number(plafondUtilisations) : null,
          expireLe: expireLe || null,
          validite,
          activationRequise: aActiver,
          zone,
          notes: notes.trim() || null,
        });
      }}
    >
      <label className="block">
        <span className="etiquette">Nom du lot *</span>
        <input className="champ" required maxLength={120} placeholder="Bowling du Lac, 500 cartes, déc. 2026" value={nom} onChange={(e) => setNom(e.target.value)} />
      </label>
      <fieldset className="space-y-2">
        <legend className="etiquette">Effet *</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="effet-lot" checked={effet === "DEBITE"} onChange={() => setEffet("DEBITE")} /> Débite un solde (carte prépayée, à créditer)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="effet-lot" checked={effet === "OFFERT"} onChange={() => setEffet("OFFERT")} /> Tirages offerts (personnel, forfait de tirages)
        </label>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={aActiver} onChange={(e) => setAActiver(e.target.checked)} />
        <span>
          À activer par le lieu (mode B)
          <span className="block text-xs text-ink-2">Les cartes sont refusées aux bornes tant que le personnel du lieu ne les a pas activées ; leur valeur n&apos;est créditée qu&apos;à l&apos;activation.</span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {effet === "DEBITE" && (
          <label className="block">
            <span className="etiquette">{aActiver ? "Valeur de chaque carte, créditée à l'activation (€)" : "Solde de départ de chaque carte (€)"}</span>
            <input className="champ" inputMode="decimal" placeholder="0 : carte vierge" value={solde} onChange={(e) => setSolde(e.target.value)} />
          </label>
        )}
        {effet === "DEBITE" && !!soldeCents && (
          <div className="sm:col-span-2">
            <ChoixOrigine nom="origine-lot" valeur={origine} onChange={setOrigine} />
          </div>
        )}
        {effet === "OFFERT" && (
          <label className="block">
            <span className="etiquette">Forfait de chaque carte (tirages)</span>
            <input className="champ" type="number" min={1} max={10000} placeholder="Vide : sans limite (personnel)" value={forfait} onChange={(e) => setForfait(e.target.value)} />
            <span className="mt-1 block text-xs text-ink-2">Mode F (« anniversaire, 5 photos ») : décompté à chaque tirage ; épuisé, l&apos;invité paie par carte bancaire.</span>
          </label>
        )}
        {effet === "OFFERT" && forfait.trim() !== "" && (
          <div className="space-y-2 sm:col-span-2">
            <ChoixOrigine nom="origine-forfait-lot" valeur={origine} onChange={setOrigine} />
            {origine === "VENDU" && (
              <label className="block w-56">
                <span className="etiquette">Prix d&apos;un forfait, vendu au lieu (€) *</span>
                <input className="champ" inputMode="decimal" placeholder="15" value={prixForfait} onChange={(e) => setPrixForfait(e.target.value)} />
              </label>
            )}
          </div>
        )}
        {effet === "DEBITE" ? (
          <label className="block">
            <span className="etiquette">Plafond par nuit (€)</span>
            <input className="champ" inputMode="decimal" placeholder="Aucun" value={plafondEuros} onChange={(e) => setPlafondEuros(e.target.value)} />
          </label>
        ) : (
          <label className="block">
            <span className="etiquette">Plafond par nuit (tirages)</span>
            <input className="champ" type="number" min={1} max={1000} placeholder="Aucun" value={plafondTirages} onChange={(e) => setPlafondTirages(e.target.value)} />
          </label>
        )}
        <label className="block">
          <span className="etiquette">Utilisations par nuit</span>
          <input className="champ" type="number" min={1} max={1000} placeholder="Aucune limite" value={plafondUtilisations} onChange={(e) => setPlafondUtilisations(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Valable jusqu&apos;au</span>
          <input className="champ" type="date" value={expireLe} onChange={(e) => setExpireLe(e.target.value)} />
        </label>
        <ChampValidite duree={duree} unite={unite} onDuree={setDuree} onUnite={setUnite} effet={effet} />
        <ChampZone valeur={zone} onChange={setZone} />
      </div>
      <label className="block">
        <span className="etiquette">Notes</span>
        <textarea className="champ" rows={2} maxLength={2000} placeholder="Imprimeur, visuel, commande…" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {lot && <p className="text-xs text-ink-2">Les réglages modifiés valent pour les cartes qui entreront ensuite, pas pour celles déjà entrées.</p>}
      {erreurSaisie && <p className="text-sm text-bad">{erreurSaisie}</p>}
      {enregistrer.error && <Erreur erreur={enregistrer.error} />}
      <button className="bouton" disabled={enregistrer.isPending}>{enregistrer.isPending ? "Enregistrement…" : "Enregistrer"}</button>
    </form>
  );
}

function DetailLot({ id, lieux, onModifier, onVoirCartes }: { id: number; lieux: LieuListe[]; onModifier: (l: Lot) => void; onVoirCartes: (lotId: number) => void }) {
  const { data: l, error } = useQuery({ queryKey: ["cartes-lieu", "lots", id], queryFn: () => api<Lot>(`/cartes-lieu/lots/${id}`) });
  const [entree, setEntree] = useState<"scan" | "csv">("scan");
  const exporter = useMutation({ mutationFn: () => telecharger(`/cartes-lieu/lots/${id}/export`) });
  if (error) return <Erreur erreur={error} />;
  if (!l) return <Chargement />;
  return (
    <div className="space-y-5 text-sm">
      <div>
        <p className="text-xl font-semibold">{l.nom}</p>
        <p className="text-ink-2">{EFFETS[l.effet]} · {reglages(l) || "sans réglage"}</p>
        {l.notes && <p className="mt-1 whitespace-pre-line text-ink-2">{l.notes}</p>}
        <p className="mt-2 tabular">
          {pluriel(l.cartes.total, "carte")} : {nombre(l.cartes.stock)} en stock, {nombre(l.cartes.auLieu)} à un lieu, {pluriel(l.cartes.desactivees, "désactivée")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="bouton-second" disabled={!l.cartes.total} onClick={() => onVoirCartes(l.id)}>Voir les cartes</button>
        <Gate perm="cartes_lieu.edit">
          <button type="button" className="bouton-second" onClick={() => onModifier(l)}>Modifier</button>
          <button type="button" className="bouton-second" disabled={!l.cartes.total || exporter.isPending} onClick={() => exporter.mutate()}>
            Exporter numéros et QR (CSV)
          </button>
        </Gate>
      </div>
      {exporter.error && <Erreur erreur={exporter.error} />}

      <Gate perm="cartes_lieu.edit">
        <section className="rounded-md border border-line p-3">
          <h3 className="mb-2 font-medium">Entrer des cartes dans le lot</h3>
          <div className="mb-3 flex gap-1" role="group" aria-label="Façon d'entrer les cartes">
            {([["scan", "Lecteur USB ou saisie"], ["csv", "Fichier CSV de l'imprimeur"]] as const).map(([k, libelle]) => (
              <button key={k} type="button" onClick={() => setEntree(k)} className={`rounded-md px-3 py-1.5 text-sm ${entree === k ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-2"}`}>
                {libelle}
              </button>
            ))}
          </div>
          {entree === "scan" ? <ScanLot lot={l} lieux={lieux} /> : <ImportLot lot={l} lieux={lieux} />}
        </section>

        <section className="rounded-md border border-line p-3">
          <h3 className="mb-1 font-medium">Confier les cartes en stock à un lieu</h3>
          <p className="mb-2 text-xs text-ink-2">Les cartes du lot encore en stock passent au lieu choisi. Celles déjà à un autre lieu ne bougent pas.</p>
          <AssocierCartes lieux={lieux} lotId={l.id} />
        </section>
      </Gate>
    </div>
  );
}

/** Où vont les cartes qui entrent : en stock (par défaut) ou directement à un lieu */
function DestinationEntree({ id, lieux, valeur, onChange }: { id: string; lieux: LieuListe[]; valeur: string; onChange: (v: string) => void }) {
  return (
    <div className="block">
      <span className="etiquette">Les cartes entrent</span>
      <ChoixLieu id={id} lieux={lieux} valeur={valeur} onChange={onChange} tous="En stock (refusées par toutes les bornes)" />
    </div>
  );
}

/**
 * Scan au lecteur USB (avenant § 2) : le lecteur tape l'UID suivi d'Entrée ; la carte est enregistrée, le champ se vide
 * et reprend le focus pour la suivante. Le numéro imprimé est facultatif : sans lui, la Régie donne le suivant.
 */
function ScanLot({ lot, lieux }: { lot: Lot; lieux: LieuListe[] }) {
  const client = useQueryClient();
  const champ = useRef<HTMLInputElement>(null);
  const [uid, setUid] = useState("");
  const [numero, setNumero] = useState("");
  const [lieuId, setLieuId] = useState("");
  const [serie, setSerie] = useState<{ id: number; uid: string; numero: string }[]>([]);
  const entrer = useMutation({
    mutationFn: () =>
      api<{ id: number; uid: string; numero: string }>(`/cartes-lieu/lots/${lot.id}/cartes`, {
        method: "POST",
        json: { uid, numero: numero.trim() || null, lieuId: lieuId ? Number(lieuId) : null },
      }),
    onSuccess: (c) => {
      setSerie((s) => [c, ...s]);
      setUid("");
      setNumero("");
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      champ.current?.focus();
    },
    onError: () => champ.current?.select(),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (uid.trim()) entrer.mutate();
      }}
    >
      <DestinationEntree id={`scan-lieu-${lot.id}`} lieux={lieux} valeur={lieuId} onChange={setLieuId} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-48 flex-1">
          <span className="etiquette">UID (lecteur USB)</span>
          <input ref={champ} autoFocus className="champ font-mono uppercase" placeholder="04A1B2C3" value={uid} onChange={(e) => setUid(e.target.value)} />
        </label>
        <label className="block w-40">
          <span className="etiquette">Numéro imprimé</span>
          <input className="champ font-mono" placeholder="Le suivant" value={numero} onChange={(e) => setNumero(e.target.value)} />
        </label>
        <button className="bouton" disabled={entrer.isPending || !uid.trim()}>{entrer.isPending ? "…" : "Entrer"}</button>
      </div>
      {entrer.error && <Erreur erreur={entrer.error} />}
      {serie.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-medium text-ink-2">{pluriel(serie.length, "carte")} entrée{serie.length > 1 ? "s" : ""} à l&apos;instant</h4>
          <ul className="max-h-40 overflow-y-auto">
            {serie.map((c) => (
              <li key={c.id} className="flex justify-between border-t border-line py-1 font-mono">
                <span>{c.numero}</span>
                <span className="text-ink-muted">{c.uid}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

/** Import du fichier de l'imprimeur : tout ou rien, les lignes refusées sont listées */
function ImportLot({ lot, lieux }: { lot: Lot; lieux: LieuListe[] }) {
  const client = useQueryClient();
  const [csv, setCsv] = useState("");
  const [lieuId, setLieuId] = useState("");
  const importer = useMutation({
    mutationFn: () => api<{ creees: number }>(`/cartes-lieu/lots/${lot.id}/import`, { method: "POST", json: { csv, lieuId: lieuId ? Number(lieuId) : null } }),
    onSuccess: () => {
      setCsv("");
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
    },
  });
  const refus = importer.error instanceof ErreurApi ? ((importer.error.corps as { erreurs?: { ligne: number; message: string }[] }).erreurs ?? []) : [];
  return (
    <div className="space-y-3">
      <DestinationEntree id={`import-lieu-${lot.id}`} lieux={lieux} valeur={lieuId} onChange={setLieuId} />
      <label className="block">
        <span className="etiquette">Fichier CSV</span>
        <input
          type="file"
          accept=".csv,.txt,text/csv"
          className="block text-sm"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setCsv(await f.text());
            e.target.value = "";
          }}
        />
      </label>
      <label className="block">
        <span className="etiquette">ou collez son contenu</span>
        <textarea className="champ font-mono text-xs" rows={5} placeholder={"uid;numero;jeton\n04A1B2C3;SZ-004127;k7Q2xW9pAbCdEfGhIjKl"} value={csv} onChange={(e) => setCsv(e.target.value)} />
      </label>
      <p className="text-xs text-ink-2">
        Colonnes UID, numéro de carte, jeton du QR (« ; », « , » ou tabulation ; en-tête facultatif). Numéro et jeton sont facultatifs : la Régie les génère.
        Au moindre refus, rien n&apos;est enregistré.
      </p>
      <button type="button" className="bouton" disabled={!csv.trim() || importer.isPending} onClick={() => importer.mutate()}>
        {importer.isPending ? "Import…" : "Importer"}
      </button>
      {importer.data && <p className="text-sm text-good">{pluriel(importer.data.creees, "carte")} entrée{importer.data.creees > 1 ? "s" : ""} dans le lot.</p>}
      {importer.error && <Erreur erreur={importer.error} />}
      {refus.length > 0 && (
        <ul className="max-h-48 overflow-y-auto text-xs">
          {refus.map((r) => (
            <li key={`${r.ligne}-${r.message}`} className="border-t border-line py-1">
              <span className="tabular text-ink-2">Ligne {r.ligne} :</span> {r.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Confier des cartes en stock à un lieu (avenant § 3) : un lot entier, ou une plage de numéros. Une carte déjà à un
 * autre lieu est refusée : il faut d'abord la remettre en stock depuis sa fiche.
 */
export function AssocierCartes({ lieux, lotId: lotFixe, lieuFixe, lots }: { lieux: LieuListe[]; lotId?: number; lieuFixe?: number; lots?: Lot[] }) {
  const client = useQueryClient();
  const [lieuId, setLieuId] = useState(lieuFixe ? String(lieuFixe) : "");
  // Fiche du lieu : un lot entier (liste des lots) ou une plage de numéros
  const [lotChoisi, setLotChoisi] = useState("");
  const lotId = lotFixe ?? (lotChoisi ? Number(lotChoisi) : undefined);
  const [de, setDe] = useState("");
  const [a, setA] = useState("");
  const associer = useMutation({
    mutationFn: () =>
      api<{ trouvees: number; associees: number; deja: number; ailleurs: { numero: string; lieu: string }[] }>("/cartes-lieu/associer", {
        method: "POST",
        json: { lieuId: Number(lieuId), ...(lotId ? { lotId } : { de, a: a || de }) },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cartes-lieu"] }),
  });
  const r = associer.data;
  return (
    <div className="space-y-3">
      {!lieuFixe && (
        <div className="block">
          <span className="etiquette">Lieu *</span>
          <ChoixLieu id={`associer-${lotFixe ?? "plage"}`} lieux={lieux} valeur={lieuId} onChange={setLieuId} tous="Choisir un lieu" />
        </div>
      )}
      {lots && !lotFixe && (
        <label className="block">
          <span className="etiquette">Lot entier</span>
          <select className="champ" value={lotChoisi} onChange={(e) => setLotChoisi(e.target.value)}>
            <option value="">Non : une plage de numéros</option>
            {lots.filter((l) => l.cartes.stock > 0).map((l) => (
              <option key={l.id} value={l.id}>{l.nom} ({pluriel(l.cartes.stock, "carte")} en stock)</option>
            ))}
          </select>
        </label>
      )}
      {!lotId && (
        <div className="flex flex-wrap gap-2">
          <label className="block w-40">
            <span className="etiquette">Du numéro *</span>
            <input className="champ font-mono" placeholder="SZ-004100" value={de} onChange={(e) => setDe(e.target.value)} />
          </label>
          <label className="block w-40">
            <span className="etiquette">au numéro</span>
            <input className="champ font-mono" placeholder="SZ-004199" value={a} onChange={(e) => setA(e.target.value)} />
          </label>
        </div>
      )}
      <button type="button" className="bouton" disabled={!lieuId || (!lotId && !de.trim()) || associer.isPending} onClick={() => associer.mutate()}>
        {associer.isPending ? "…" : "Confier au lieu"}
      </button>
      {associer.error && <Erreur erreur={associer.error} />}
      {r && (
        <div className="text-sm">
          <p className="tabular">
            {r.trouvees ? (
              <>
                {pluriel(r.associees, "carte")} confiée{r.associees > 1 ? "s" : ""} au lieu
                {r.deja > 0 && `, ${nombre(r.deja)} y étai${r.deja > 1 ? "ent" : "t"} déjà`}
                {r.ailleurs.length > 0 && `, ${nombre(r.ailleurs.length)} refusée${r.ailleurs.length > 1 ? "s" : ""} (à un autre lieu)`}.
              </>
            ) : (
              "Aucune carte avec ces numéros."
            )}
          </p>
          {r.ailleurs.length > 0 && (
            <ul className="mt-1 max-h-32 overflow-y-auto text-xs text-ink-2">
              {r.ailleurs.map((c) => <li key={c.numero}><span className="font-mono">{c.numero}</span> : {c.lieu}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
