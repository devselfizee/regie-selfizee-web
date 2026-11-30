"use client";

import Link from "next/link";
import { Suspense, useDeferredValue, useState } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs, type LieuListe } from "@/lib/api";
import { date, dateHeure, euros, jour, nombre } from "@/lib/format";
import { STATUTS_PAIEMENT } from "@/components/RecapCommande";
import { Gate, PageGuard } from "@/lib/perms";
import { Badge, Chargement, EnTete, Erreur, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { ChoixLieu } from "@/components/ChoixLieu";
import { BoutonExport } from "@/components/BoutonExport";
import { FormulaireLot, remise } from "@/components/FormulaireLotCodes";
import { RenommerCode } from "@/components/RenommerCode";

// Codes de remise (demande de Sébastien, 02/11/2026) : impressions offertes ou remisées, saisies sur la borne.

type Etat = "a_utiliser" | "entame" | "epuise" | "expire" | "desactive";
const ETATS: Record<Etat, { libelle: string; ton: "ok" | "warn" | "crit" | "neutre" }> = {
  a_utiliser: { libelle: "À utiliser", ton: "ok" },
  entame: { libelle: "Utilisé en partie", ton: "warn" },
  epuise: { libelle: "Épuisé", ton: "neutre" },
  expire: { libelle: "Expiré", ton: "neutre" },
  desactive: { libelle: "Désactivé", ton: "crit" },
};

interface CodeRemise {
  id: number;
  code: string;
  lotId: number;
  libelle: string | null;
  type: "OFFERT" | "POURCENTAGE";
  pourcentage: number | null;
  quantite: number;
  utilise: number;
  restant: number;
  lieu: { id: number; enseigne: string } | null;
  seulementLieu: boolean;
  afficherRestant: boolean;
  expireLe: string;
  creeLe: string;
  desactiveLe: string | null;
  etat: Etat;
  nbUtilisations: number;
  derniereUtilisation: string | null;
}

interface PageCodes {
  total: number;
  page: number;
  parPage: number;
  lignes: CodeRemise[];
  /** Tous les codes du filtre (pour « tout sélectionner ») */
  ids: number[];
  lots: { id: number; libelle: string | null; nbCodes: number; createdAt: string; lieu: { enseigne: string } | null }[];
}


export default function PageCodesRemise() {
  return (
    <PageGuard perm="pages.codes_remise.view">
      {/* useSearchParams (lien depuis la fiche d'un lieu : ?lieuId=&lotId=) demande une frontière Suspense */}
      <Suspense fallback={<Chargement />}>
        <Codes />
      </Suspense>
    </PageGuard>
  );
}

function Codes() {
  const parametres = useSearchParams();
  // ?q=&id= : lien depuis le récapitulatif d'une vente (code utilisé)
  const [q, setQ] = useState(() => parametres.get("q") ?? "");
  const [lieuId, setLieuId] = useState(() => parametres.get("lieuId") ?? "");
  const [lotId, setLotId] = useState(() => parametres.get("lotId") ?? "");
  const [statut, setStatut] = useState("");
  const [page, setPage] = useState(1);
  const [creation, setCreation] = useState(false);
  const [detail, setDetail] = useState<number | null>(() => Number(parametres.get("id")) || null);
  // Sélection (un, plusieurs ou tous les codes du filtre) pour supprimer un lot créé par erreur
  const [choisis, setChoisis] = useState<Set<number>>(new Set());
  const client = useQueryClient();
  const changer = <T,>(maj: (v: T) => void) => (v: T) => {
    maj(v);
    setPage(1);
    setChoisis(new Set());
  };
  const recherche = useDeferredValue(q.trim());
  const filtres = { q: recherche || undefined, lieuId: lieuId || undefined, lotId: lotId || undefined, statut: statut || undefined };
  const query = qs({ ...filtres, page });
  const { data, error, isPending, isFetching } = useQuery({
    queryKey: ["codes-remise", query],
    queryFn: () => api<PageCodes>(`/codes-remise${query}`),
    placeholderData: keepPreviousData,
  });
  const lieux = useQuery({ queryKey: ["lieux", "codes"], queryFn: () => api<LieuListe[]>("/lieux?statut="), staleTime: 5 * 60_000 });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.parPage)) : 1;
  const surPage = data?.lignes.map((c) => c.id) ?? [];
  const pageChoisie = surPage.length > 0 && surPage.every((id) => choisis.has(id));
  const basculer = (ids: number[], oui: boolean) =>
    setChoisis((s) => {
      const n = new Set(s);
      for (const id of ids) if (oui) n.add(id); else n.delete(id);
      return n;
    });
  const supprimer = useMutation({
    mutationFn: (ids: number[]) => api<{ supprimes: number; lotsSupprimes: number }>("/codes-remise/supprimer", { method: "POST", json: { ids } }),
    onSuccess: (r) => {
      setChoisis(new Set());
      // Un lot supprimé ne peut plus servir de filtre
      if (r.lotsSupprimes) setLotId("");
      client.invalidateQueries({ queryKey: ["codes-remise"] });
      client.invalidateQueries({ queryKey: ["lieu"] });
      client.invalidateQueries({ queryKey: ["suivi"] });
    },
  });

  return (
    <>
      <EnTete
        titre="Codes de remise"
        sousTitre="Impressions offertes ou remisées, à saisir sur la borne. Un clic sur un code montre où et quand il a servi."
        actions={
          <>
            <BoutonExport chemin={`/codes-remise/export.xlsx${qs(filtres)}`}>Exporter (Excel)</BoutonExport>
            <Gate perm="codes_remise.edit">
              <button type="button" className="bouton" onClick={() => setCreation(true)}>
                Générer des codes
              </button>
            </Gate>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="etiquette">Code</span>
          <input className="champ font-mono uppercase" placeholder="K7PX2" value={q} onChange={(e) => changer(setQ)(e.target.value)} />
        </label>
        <div className="block">
          <span className="etiquette">Lieu</span>
          <ChoixLieu id="codes-lieu" lieux={lieux.data ?? []} valeur={lieuId} onChange={changer(setLieuId)} tous="Tous" />
        </div>
        <label className="block">
          <span className="etiquette">État</span>
          <select className="champ" value={statut} onChange={(e) => changer(setStatut)(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(ETATS).map(([k, e]) => <option key={k} value={k}>{e.libelle}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="etiquette">Lot</span>
          <select className="champ" value={lotId} onChange={(e) => changer(setLotId)(e.target.value)}>
            <option value="">Tous</option>
            {data?.lots.map((l) => (
              <option key={l.id} value={l.id}>
                #{l.id} {l.libelle ?? ""} · {l.nbCodes} code{l.nbCodes > 1 ? "s" : ""}{l.lieu ? ` · ${l.lieu.enseigne}` : ""} · {date(l.createdAt)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {data && (
        <p className="mb-3 text-sm">
          <strong className="tabular">{nombre(data.total)}</strong> code{data.total > 1 ? "s" : ""}
          {isFetching ? " · mise à jour…" : ""}
        </p>
      )}
      {choisis.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent/40 bg-accent/5 px-4 py-2 text-sm">
          <strong className="tabular">{nombre(choisis.size)} code{choisis.size > 1 ? "s" : ""} sélectionné{choisis.size > 1 ? "s" : ""}</strong>
          {data && pageChoisie && data.total > choisis.size && (
            <button type="button" className="text-accent hover:underline" onClick={() => basculer(data.ids, true)}>
              Sélectionner les {nombre(data.total)} codes du filtre
            </button>
          )}
          <button type="button" className="text-ink-2 hover:underline" onClick={() => setChoisis(new Set())}>Tout désélectionner</button>
          <button
            type="button"
            className="bouton-second ml-auto text-bad"
            disabled={supprimer.isPending}
            onClick={() =>
              confirm(`Supprimer définitivement ${choisis.size} code${choisis.size > 1 ? "s" : ""} ? Ils ne pourront plus être saisis sur la borne. Un code déjà utilisé ne se supprime pas (désactivez-le).`) &&
              supprimer.mutate([...choisis])
            }
          >
            {supprimer.isPending ? "Suppression…" : "Supprimer"}
          </button>
        </div>
      )}
      {supprimer.error && <Erreur erreur={supprimer.error} />}
      {error && <Erreur erreur={error} />}
      {isPending && !error && <Chargement />}
      {data && !data.lignes.length && <Vide>Aucun code ne correspond. « Générer des codes » pour en créer.</Vide>}
      {data && data.lignes.length > 0 && (
        <div className="carte overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="w-10 py-3 pl-4">
                  <input
                    type="checkbox"
                    aria-label="Sélectionner les codes de la page"
                    checked={pageChoisie}
                    onChange={(e) => basculer(surPage, e.target.checked)}
                  />
                </th>
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Remise</th>
                <th className="px-4 py-3 text-right font-medium">Utilisées</th>
                <th className="px-4 py-3 text-right font-medium">Restantes</th>
                <th className="px-4 py-3 font-medium">Lieu · valable</th>
                <th className="px-4 py-3 font-medium">Expire le</th>
                <th className="px-4 py-3 font-medium">Dernière utilisation</th>
                <th className="px-4 py-3 font-medium">État</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {data.lignes.map((c) => (
                <tr
                  key={c.id}
                  className={`cursor-pointer border-t border-line hover:bg-surface-2 ${choisis.has(c.id) ? "bg-accent/5" : ""}`}
                  onClick={() => setDetail(c.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setDetail(c.id)}
                  aria-label={`Détail du code ${c.code}`}
                >
                  <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Sélectionner le code ${c.code}`}
                      checked={choisis.has(c.id)}
                      onChange={(e) => basculer([c.id], e.target.checked)}
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                  </td>
                  <td className="px-4 py-2.5 font-mono font-medium tracking-wider">{c.code}</td>
                  <td className="px-4 py-2.5">{remise(c)}</td>
                  <td className="px-4 py-2.5 text-right">{nombre(c.utilise)}</td>
                  <td className="px-4 py-2.5 text-right">{nombre(c.restant)}</td>
                  <td className="px-4 py-2.5">
                    {c.lieu ? c.lieu.enseigne : <span className="text-ink-muted">—</span>}
                    <span className="block text-xs text-ink-muted">{c.seulementLieu && c.lieu ? "ce lieu seulement" : "toutes les bornes"}</span>
                  </td>
                  <td className="px-4 py-2.5">{jour(c.expireLe)}</td>
                  <td className="px-4 py-2.5 text-ink-2">{c.derniereUtilisation ? dateHeure(c.derniereUtilisation) : "—"}</td>
                  <td className="px-4 py-2.5"><Badge ton={ETATS[c.etat].ton}>{ETATS[c.etat].libelle}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-2 text-sm">
          <button type="button" className="bouton-second !py-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Précédents</button>
          <span className="text-ink-2 tabular">Page {page} / {pages}</span>
          <button type="button" className="bouton-second !py-1" disabled={page >= pages} onClick={() => setPage(page + 1)}>Suivants →</button>
        </div>
      )}

      <Modale titre="Générer des codes" ouverte={creation} onFermer={() => setCreation(false)}>
        {creation && (
          <FormulaireLot
            lieux={lieux.data ?? []}
            onCree={(lot) => {
              setCreation(false);
              setStatut("");
              setLieuId("");
              setQ("");
              setLotId(String(lot));
              setPage(1);
            }}
          />
        )}
      </Modale>
      <Modale titre="Code de remise" large ouverte={detail !== null} onFermer={() => setDetail(null)}>
        {detail !== null && <DetailCode id={detail} />}
      </Modale>
    </>
  );
}

interface Detail extends CodeRemise {
  /** Quand et comment le code a été généré : à la main (lot) ou gagné à la carte à gratter de la page souvenir */
  origine:
    | { type: "manuel"; le: string; par: { prenom: string | null; nom: string | null } | null; nbCodes: number }
    | { type: "carte_a_gratter"; le: string; grattee: string | null; codeEvent: string; evenement: string | null; lieu: { id: number; enseigne: string } | null; photoUuid: string };
  utilisations: { id: string; horodatage: string; demandees: number; accordees: number; utilisationId: string | null; borne: { id: number; identifiant: string }; lieu: { id: number; enseigne: string } | null;
    /** Vente(s) de cette utilisation (code_utilisation_id, séance ou transaction) */
    ventes: { id: string; transactionIdModule: string }[];
  }[];
  /** Ventes faites avec ce code : code_remise envoyé par la borne, ou séance d'une utilisation */
  ventes: { id: string; transactionIdModule: string; horodatage: string; statut: string; montantTtcCents: number; nbTirages: number; borne: { id: number; identifiant: string }; lieu: { id: number; enseigne: string } | null }[];
}

/** Corriger le lot du code : impressions (ou utilisations en %) par code, date de validité (demande de Sébastien du 27/11/2026). */
function ModifierLot({ c, nbCodes }: { c: Detail; nbCodes: number }) {
  const client = useQueryClient();
  const [ouvert, setOuvert] = useState(false);
  const [quantite, setQuantite] = useState(String(c.quantite));
  const [expireLe, setExpireLe] = useState(c.expireLe.slice(0, 10));
  const [afficherRestant, setAfficherRestant] = useState(c.afficherRestant);
  const modifier = useMutation({
    mutationFn: () => api(`/codes-remise/lots/${c.lotId}/modifier`, { method: "POST", json: { quantite: Number(quantite), expireLe, afficherRestant } }),
    onSuccess: () => {
      setOuvert(false);
      client.invalidateQueries({ queryKey: ["codes-remise"] });
      client.invalidateQueries({ queryKey: ["lieu"] });
    },
  });
  if (!ouvert)
    return (
      <button type="button" className="bouton-second" onClick={() => { modifier.reset(); setOuvert(true); }}>
        Modifier la remise
      </button>
    );
  return (
    <form
      className="w-full space-y-2 rounded-lg border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        modifier.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="etiquette">{c.type === "OFFERT" ? "Impressions par code" : "Utilisations par code"}</span>
          <input className="champ" type="number" min={Math.max(1, c.utilise)} required value={quantite} onChange={(e) => setQuantite(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Valable jusqu&apos;au</span>
          <input className="champ" type="date" required value={expireLe} onChange={(e) => setExpireLe(e.target.value)} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={afficherRestant} onChange={(e) => setAfficherRestant(e.target.checked)} /> Afficher le décompte restant sur la borne
      </label>
      {nbCodes > 1 && <p className="text-xs text-warn-ink">S&apos;applique aux {nombre(nbCodes)} codes du lot #{c.lotId}.</p>}
      <div className="flex items-center gap-2">
        <button type="submit" className="bouton" disabled={modifier.isPending}>Enregistrer</button>
        <button type="button" className="text-sm text-ink-2 hover:underline" onClick={() => setOuvert(false)}>Annuler</button>
      </div>
      {modifier.error && <Erreur erreur={modifier.error} />}
    </form>
  );
}

function DetailCode({ id }: { id: number }) {
  const client = useQueryClient();
  const { data: c, error } = useQuery({ queryKey: ["codes-remise", "detail", id], queryFn: () => api<Detail>(`/codes-remise/${id}`) });
  const basculer = useMutation({
    mutationFn: (actif: boolean) => api(`/codes-remise/${id}/desactiver`, { method: "POST", json: { actif } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["codes-remise"] }),
  });
  if (error) return <Erreur erreur={error} />;
  if (!c) return <Chargement />;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-2xl font-semibold tracking-widest">{c.code}</span>
        <Badge ton={ETATS[c.etat].ton}>{ETATS[c.etat].libelle}</Badge>
        {c.utilise === 0 && !c.utilisations.length && c.origine.type === "manuel" && <RenommerCode id={c.id} code={c.code} taille="normal" />}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-ink-2">Remise</dt><dd>{remise(c)}</dd>
        <dt className="text-ink-2">Utilisées</dt><dd className="tabular">{nombre(c.utilise)} sur {nombre(c.quantite)} · reste {nombre(c.restant)}</dd>
        <dt className="text-ink-2">Lieu</dt>
        <dd>
          {c.lieu ? <Link className="hover:underline" href={`/lieux/${c.lieu.id}`}>{c.lieu.enseigne}</Link> : "—"} · {c.seulementLieu && c.lieu ? "valable dans ce lieu seulement" : "valable sur toutes les bornes"}
        </dd>
        <dt className="text-ink-2">Valable jusqu&apos;au</dt><dd>{jour(c.expireLe)}</dd>
        <dt className="text-ink-2">Sur la borne</dt><dd>{c.afficherRestant ? "le décompte restant est affiché" : "décompte restant masqué"}</dd>
        <dt className="text-ink-2">Lot</dt><dd>#{c.lotId}{c.libelle ? ` ${c.libelle}` : ""}</dd>
        <dt className="text-ink-2">Généré</dt>
        <dd>
          {c.origine.type === "carte_a_gratter" ? (
            <>
              le {dateHeure(c.origine.le)}, gagné à la carte à gratter de la page souvenir
              <span className="block text-xs text-ink-2">
                Séance de l&apos;événement {c.origine.codeEvent}
                {c.origine.evenement && ` (${c.origine.evenement})`}
                {c.origine.lieu && <> · <Link className="hover:underline" href={`/lieux/${c.origine.lieu.id}`}>{c.origine.lieu.enseigne}</Link></>}
                {" · "}
                {c.origine.grattee ? `carte grattée le ${dateHeure(c.origine.grattee)}` : "carte pas encore grattée"}
              </span>
            </>
          ) : (
            <>
              le {dateHeure(c.origine.le)}, à la main dans Codes de remise
              {c.origine.par && ` par ${[c.origine.par.prenom, c.origine.par.nom].filter(Boolean).join(" ")}`}
              <span className="block text-xs text-ink-2">lot de {nombre(c.origine.nbCodes)} code{c.origine.nbCodes > 1 ? "s" : ""}</span>
            </>
          )}
        </dd>
      </dl>

      <div>
        <h3 className="mb-1 text-xs font-medium text-ink-2">Utilisations ({c.utilisations.length})</h3>
        {c.utilisations.length ? (
          <table className="w-full">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Date</th>
                <th className="py-1.5 pr-3 font-medium">Borne · lieu</th>
                <th className="py-1.5 pr-3 text-right font-medium">Accordées</th>
                <th className="py-1.5 font-medium">Séance</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {c.utilisations.map((u) => (
                <tr key={u.id} className="border-t border-line">
                  <td className="py-1.5 pr-3">{dateHeure(u.horodatage)}</td>
                  <td className="py-1.5 pr-3">{u.borne.identifiant}{u.lieu ? ` · ${u.lieu.enseigne}` : ""}</td>
                  <td className="py-1.5 pr-3 text-right">
                    {u.accordees}
                    {u.accordees < u.demandees && <span className="text-xs text-warn-ink"> / {u.demandees} demandées</span>}
                  </td>
                  <td className="py-1.5 font-mono text-xs text-ink-2">
                    {u.utilisationId ?? "—"}
                    {u.ventes.map((v) => (
                      <Link key={v.id} className="block font-sans text-accent hover:underline" href={`/paiements?q=${encodeURIComponent(v.transactionIdModule)}`}>
                        Vente {v.transactionIdModule}
                      </Link>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-ink-muted">Pas encore utilisé.</p>
        )}
      </div>

      <div>
        <h3 className="mb-1 text-xs font-medium text-ink-2">Ventes avec ce code ({c.ventes.length})</h3>
        {c.ventes.length ? (
          <table className="w-full">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Date</th>
                <th className="py-1.5 pr-3 font-medium">Borne · lieu</th>
                <th className="py-1.5 pr-3 font-medium">Vente</th>
                <th className="py-1.5 text-right font-medium">Montant</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {c.ventes.map((v) => (
                <tr key={v.id} className="border-t border-line">
                  <td className="py-1.5 pr-3">
                    <Link className="text-accent hover:underline" href={`/paiements?q=${encodeURIComponent(v.transactionIdModule)}`}>{dateHeure(v.horodatage)}</Link>
                  </td>
                  <td className="py-1.5 pr-3">{v.borne.identifiant}{v.lieu ? ` · ${v.lieu.enseigne}` : ""}</td>
                  <td className="py-1.5 pr-3">
                    {v.nbTirages} impression{v.nbTirages > 1 ? "s" : ""}
                    <span className="text-xs text-ink-2"> · {STATUTS_PAIEMENT[v.statut]?.libelle ?? v.statut}</span>
                  </td>
                  <td className="py-1.5 text-right">{euros(v.montantTtcCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-ink-muted">
            Aucune vente reliée{c.utilisations.length ? " : la borne n'a pas encore envoyé le code (code_remise) avec la vente" : ""}.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-3 border-t border-line pt-3">
        {c.origine.type === "manuel" && (
          <Gate perm="codes_remise.edit">
            <ModifierLot c={c} nbCodes={c.origine.nbCodes} />
          </Gate>
        )}
        {c.desactiveLe ? (
          <button type="button" className="bouton-second" disabled={basculer.isPending} onClick={() => basculer.mutate(true)}>Réactiver le code</button>
        ) : (
          <button
            type="button"
            className="bouton-second text-bad"
            disabled={basculer.isPending}
            onClick={() => confirm(`Désactiver le code ${c.code} ? La borne le refusera.`) && basculer.mutate(false)}
          >
            Désactiver le code
          </button>
        )}
        {basculer.error && <Erreur erreur={basculer.error} />}
      </div>
    </div>
  );
}
