"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { euros } from "@/lib/format";
import { Erreur, Chargement } from "@/components/Etat";
import { Gate } from "@/lib/perms";
import { centimes, saisieEuros } from "@/components/cartesLieuCommun";

// Packs de la recharge en ligne (mode C, avenant « gestion des cartes », § 5 et § 9 : montants définis par nous). L'invité
// paie le prix et reçoit le crédit ; l'écart est un bonus, crédit offert (hors commission). Onglet affiché seulement si
// Stripe est configuré (variables STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET de l'API).

export interface PackRecharge {
  id: number;
  libelle: string | null;
  prixCents: number;
  creditCents: number;
  populaire: boolean;
  ordre: number;
  actif: boolean;
}

export interface EtatPacks {
  stripeActif: boolean;
  test: boolean;
  packs: PackRecharge[];
}

export const usePacks = (actif = true) =>
  useQuery({ queryKey: ["cartes-lieu", "packs"], queryFn: () => api<EtatPacks>("/cartes-lieu/packs"), enabled: actif, staleTime: 60_000 });

const economie = (p: Pick<PackRecharge, "prixCents" | "creditCents">) => (p.creditCents > p.prixCents ? Math.round((1 - p.prixCents / p.creditCents) * 100) : 0);

export function PacksRecharge() {
  const { data, error } = usePacks();
  const [edition, setEdition] = useState<PackRecharge | "nouveau" | null>(null);
  if (error) return <Erreur erreur={error} />;
  if (!data) return <Chargement />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Packs proposés à l&apos;invité sur la page de sa carte (QR code au dos), payés en ligne par Stripe : la carte est créditée dès la confirmation du paiement.
        Le prix payé entre dans le CA ; le bonus (crédit au-delà du prix) est du crédit offert, sans commission.
        {data.test && <strong className="ml-1 text-warn">Stripe est en mode test : aucun vrai paiement.</strong>}
      </p>
      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-2">
            <tr>
              <th className="px-4 py-3 font-medium">Pack</th>
              <th className="px-4 py-3 text-right font-medium">Prix payé</th>
              <th className="px-4 py-3 text-right font-medium">Crédit donné</th>
              <th className="px-4 py-3 text-right font-medium">Économie</th>
              <th className="px-4 py-3 font-medium">Affichage</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="tabular">
            {data.packs.map((p) => (
              <tr key={p.id} className={`border-t border-line ${p.actif ? "" : "text-ink-muted"}`}>
                <td className="px-4 py-2.5">{p.libelle || "—"}{p.populaire && <span className="ml-2 text-xs font-medium text-accent">Populaire</span>}</td>
                <td className="px-4 py-2.5 text-right">{euros(p.prixCents)}</td>
                <td className="px-4 py-2.5 text-right">{euros(p.creditCents)}</td>
                <td className="px-4 py-2.5 text-right">{economie(p) ? `−${economie(p)} %` : "—"}</td>
                <td className="px-4 py-2.5">{p.actif ? `ordre ${p.ordre}` : "retiré"}</td>
                <td className="px-4 py-2.5 text-right">
                  <Gate perm="cartes_lieu.edit">
                    <button type="button" className="text-accent hover:underline" onClick={() => setEdition(p)}>Modifier</button>
                  </Gate>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Gate perm="cartes_lieu.edit">
        {edition ? (
          <FormulairePack key={edition === "nouveau" ? "nouveau" : edition.id} pack={edition === "nouveau" ? undefined : edition} onFini={() => setEdition(null)} />
        ) : (
          <button type="button" className="bouton" onClick={() => setEdition("nouveau")}>Nouveau pack</button>
        )}
      </Gate>
    </div>
  );
}

function FormulairePack({ pack, onFini }: { pack?: PackRecharge; onFini: () => void }) {
  const client = useQueryClient();
  const [libelle, setLibelle] = useState(pack?.libelle ?? "");
  const [prix, setPrix] = useState(pack ? saisieEuros(pack.prixCents) : "");
  const [credit, setCredit] = useState(pack ? saisieEuros(pack.creditCents) : "");
  const [populaire, setPopulaire] = useState(pack?.populaire ?? false);
  const [ordre, setOrdre] = useState(String(pack?.ordre ?? 0));
  const [actif, setActif] = useState(pack?.actif ?? true);
  const [erreurSaisie, setErreurSaisie] = useState<string | null>(null);
  const enregistrer = useMutation({
    mutationFn: (corps: Record<string, unknown>) =>
      pack ? api(`/cartes-lieu/packs/${pack.id}`, { method: "PATCH", json: corps }) : api("/cartes-lieu/packs", { method: "POST", json: corps }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["cartes-lieu", "packs"] });
      onFini();
    },
  });
  return (
    <form
      className="carte space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const prixCents = centimes(prix);
        const creditCents = centimes(credit);
        if (!prixCents || !creditCents) return setErreurSaisie("Montants invalides : saisissez par exemple 20 et 24,50.");
        if (creditCents < prixCents) return setErreurSaisie("Le crédit donné ne peut pas être inférieur au prix payé.");
        setErreurSaisie(null);
        enregistrer.mutate({ libelle: libelle.trim() || null, prixCents, creditCents, populaire, ordre: Number(ordre) || 0, actif });
      }}
    >
      <h3 className="font-medium">{pack ? "Modifier le pack" : "Nouveau pack"}</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block">
          <span className="etiquette">Prix payé (€) *</span>
          <input className="champ" inputMode="decimal" placeholder="20" value={prix} onChange={(e) => setPrix(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Crédit donné (€) *</span>
          <input className="champ" inputMode="decimal" placeholder="24,50" value={credit} onChange={(e) => setCredit(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Libellé</span>
          <input className="champ" maxLength={60} placeholder="Vide : « 7 photos »" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Ordre</span>
          <input className="champ" type="number" min={0} max={1000} value={ordre} onChange={(e) => setOrdre(e.target.value)} />
        </label>
      </div>
      <p className="text-xs text-ink-2">Sans libellé, la page affiche le nombre de photos : crédit ÷ prix d&apos;une photo dans le lieu de la carte.</p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={populaire} onChange={(e) => setPopulaire(e.target.checked)} /> Mis en avant (« Populaire »)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} /> Proposé aux invités</label>
      </div>
      {erreurSaisie && <p className="text-sm text-bad">{erreurSaisie}</p>}
      {enregistrer.error && <Erreur erreur={enregistrer.error} />}
      <div className="flex gap-2">
        <button className="bouton" disabled={enregistrer.isPending}>Enregistrer</button>
        <button type="button" className="bouton-second" onClick={onFini}>Annuler</button>
      </div>
    </form>
  );
}
