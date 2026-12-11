"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { dateHeure } from "@/lib/format";
import { Badge, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { ouvrirALaPlace } from "@/lib/commeCompte";

// Comptes clients d'une entreprise (realm Keycloak « regie », option 2 du 20/11/2026) : page Entreprises (Selfizee)
// et « Mon entreprise » (client admin). Mêmes écrans, l'API impose le périmètre.

export interface CompteClient {
  id: number;
  email: string;
  nom: string;
  prenom: string;
  isActive: boolean;
  profilId: number | null;
  /** Accès cochés : profils de l'Admin Panel */
  profilIds: number[];
  /** Lieux cochés ; aucun = tous les lieux de l'entreprise */
  lieuIds: number[];
  invitationEnvoyeeLe: string | null;
  createdAt: string;
}
export interface DonneesComptes {
  lieux: { id: number; enseigne: string; ville: string | null }[];
  comptes: CompteClient[];
  profils: { id: number; libelle: string }[];
}

/**
 * `base` : préfixe des routes de l'API (« /entreprises/12 » ou « /mon-entreprise ») ; `cle` : la requête à rafraîchir ;
 * `moiId` : le compte connecté (client admin), qui ne peut ni se désactiver ni changer ses accès ;
 * `peutSeConnecter` : salarié qui a le droit de se connecter à la place d'un compte (page Entreprises seulement).
 */
export function ComptesEntreprise({ base, cle, donnees, moiId, peutGerer, peutSeConnecter = false }: { base: string; cle: unknown[]; donnees: DonneesComptes; moiId?: number; peutGerer: boolean; peutSeConnecter?: boolean }) {
  const client = useQueryClient();
  const [edition, setEdition] = useState<CompteClient | "nouveau" | null>(null);
  const rafraichir = () => client.invalidateQueries({ queryKey: cle });
  const basculer = useMutation({
    mutationFn: (c: CompteClient) => api(`${base}/comptes/${c.id}`, { method: "PATCH", json: { isActive: !c.isActive } }),
    onSuccess: rafraichir,
  });
  const inviter = useMutation({
    mutationFn: (c: CompteClient) => api(`${base}/comptes/${c.id}/invitation`, { method: "POST" }),
    onSuccess: rafraichir,
  });
  // Se connecter à la place du compte : l'API vérifie le droit et note l'ouverture, puis la page se recharge vue comme lui
  const connexion = useMutation({
    mutationFn: (c: CompteClient) => api<{ id: number; email: string; nom: string; prenom: string }>(`${base}/comptes/${c.id}/connexion`, { method: "POST" }),
    onSuccess: (c) => ouvrirALaPlace({ id: c.id, nom: [c.prenom, c.nom].filter(Boolean).join(" ") || c.email }),
  });
  const avecActions = peutGerer || peutSeConnecter;
  const profil = (id: number) => donnees.profils.find((p) => p.id === id)?.libelle ?? `Profil n° ${id}`;
  const accesDe = (c: CompteClient) => {
    const ids = c.profilIds.length ? c.profilIds : c.profilId ? [c.profilId] : [];
    return ids.length ? ids.map(profil).join(" · ") : "—";
  };
  const lieuxDe = (c: CompteClient) =>
    c.lieuIds.length ? c.lieuIds.map((id) => donnees.lieux.find((l) => l.id === id)?.enseigne ?? `Lieu n° ${id}`).join(", ") : "Tous les lieux de l'entreprise";

  return (
    <>
      {peutGerer && (
        <div className="mb-3 flex justify-end">
          <button type="button" className="bouton" onClick={() => setEdition("nouveau")} disabled={!donnees.profils.length}>
            Inviter un compte
          </button>
        </div>
      )}
      {peutGerer && !donnees.profils.length && (
        <p className="mb-3 rounded-md bg-warn-bg p-3 text-sm text-warn-ink">Aucun profil client n&apos;est encore configuré : impossible d&apos;inviter un compte pour le moment.</p>
      )}
      {(basculer.error || inviter.error || connexion.error) && <p role="alert" className="mb-3 text-sm text-bad">{(basculer.error ?? inviter.error ?? connexion.error)?.message}</p>}
      {inviter.isSuccess && <p className="mb-3 text-sm text-ok-ink">Invitation renvoyée.</p>}
      {!donnees.comptes.length ? (
        <Vide>Aucun compte pour le moment. Chaque compte reçoit un e-mail pour choisir son mot de passe.</Vide>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-2">
              <tr>
                <th className="px-3 py-2 font-medium">Personne</th>
                <th className="px-3 py-2 font-medium">Accès</th>
                <th className="px-3 py-2 font-medium">Lieux visibles</th>
                <th className="px-3 py-2 font-medium">Statut</th>
                {avecActions && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {donnees.comptes.map((c) => (
                <tr key={c.id} className={c.isActive ? "" : "text-ink-muted"}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{[c.prenom, c.nom].filter(Boolean).join(" ")}{c.id === moiId && <span className="ml-1 text-xs text-ink-muted">(vous)</span>}</div>
                    <div className="text-xs text-ink-2">{c.email}</div>
                  </td>
                  <td className="max-w-xs px-3 py-2 text-xs">{accesDe(c)}</td>
                  <td className="max-w-xs px-3 py-2 text-xs text-ink-2">{lieuxDe(c)}</td>
                  <td className="px-3 py-2">
                    {c.isActive ? <Badge ton="ok">Actif</Badge> : <Badge ton="neutre">Désactivé</Badge>}
                    {c.invitationEnvoyeeLe && <div className="mt-0.5 text-xs text-ink-muted">Invité le {dateHeure(c.invitationEnvoyeeLe)}</div>}
                  </td>
                  {avecActions && (
                    <td className="space-x-3 px-3 py-2 text-right whitespace-nowrap">
                      {peutSeConnecter && c.isActive && (
                        <button
                          type="button"
                          className="text-xs font-semibold text-accent hover:underline"
                          disabled={connexion.isPending || connexion.isSuccess}
                          title="Voir la Régie comme cette personne, avec ses droits et ses lieux. Un bouton « Revenir à mon compte » reste affiché en haut."
                          onClick={() => connexion.mutate(c)}
                        >
                          {connexion.variables?.id === c.id && (connexion.isPending || connexion.isSuccess) ? "Connexion…" : "Se connecter à sa place"}
                        </button>
                      )}
                      {peutGerer && <button type="button" className="text-xs text-accent hover:underline" onClick={() => setEdition(c)}>Modifier</button>}
                      {peutGerer && c.isActive && (
                        <button type="button" className="text-xs text-accent hover:underline" disabled={inviter.isPending} onClick={() => inviter.mutate(c)}>
                          Renvoyer l&apos;invitation
                        </button>
                      )}
                      {peutGerer && c.id !== moiId && (
                        <button type="button" className="text-xs text-accent hover:underline" disabled={basculer.isPending} onClick={() => basculer.mutate(c)}>
                          {c.isActive ? "Désactiver" : "Réactiver"}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modale titre={edition === "nouveau" ? "Inviter un compte" : "Modifier le compte"} ouverte={edition !== null} onFermer={() => setEdition(null)}>
        {edition !== null && (
          <FormCompte
            base={base}
            compte={edition === "nouveau" ? null : edition}
            donnees={donnees}
            soiMeme={edition !== "nouveau" && edition.id === moiId}
            onFini={() => {
              rafraichir();
              setEdition(null);
            }}
          />
        )}
      </Modale>
    </>
  );
}

function FormCompte({ base, compte, donnees, soiMeme, onFini }: { base: string; compte: CompteClient | null; donnees: DonneesComptes; soiMeme: boolean; onFini: () => void }) {
  const [f, setF] = useState({
    email: "",
    prenom: "",
    nom: "",
    profilIds: new Set<number>(compte ? (compte.profilIds.length ? compte.profilIds : compte.profilId ? [compte.profilId] : []) : []),
    lieuIds: new Set<number>(compte?.lieuIds ?? []),
  });
  const basculer = (champ: "lieuIds" | "profilIds", id: number) =>
    setF((f) => {
      const s = new Set(f[champ]);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return { ...f, [champ]: s };
    });
  const enregistrer = useMutation({
    mutationFn: () => {
      const lieuIds = [...f.lieuIds];
      const profilIds = [...f.profilIds];
      if (compte) return api(`${base}/comptes/${compte.id}`, { method: "PATCH", json: soiMeme ? { lieuIds } : { lieuIds, profilIds } });
      return api(`${base}/comptes`, { method: "POST", json: { email: f.email, prenom: f.prenom, nom: f.nom, profilIds, lieuIds } });
    },
    onSuccess: onFini,
  });

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enregistrer.mutate(); }}>
      {compte ? (
        <div className="rounded-md bg-surface-2 p-3 text-sm">
          <div className="font-medium">{[compte.prenom, compte.nom].filter(Boolean).join(" ")}</div>
          <div className="text-ink-2">{compte.email}</div>
          <p className="mt-1 text-xs text-ink-muted">Nom et e-mail se changent depuis le compte de la personne, pas ici.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="etiquette">Prénom *</span>
              <input className="champ" required value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} />
            </label>
            <label className="block">
              <span className="etiquette">Nom *</span>
              <input className="champ" required value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} />
            </label>
          </div>
          <label className="block">
            <span className="etiquette">E-mail *</span>
            <input className="champ" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <span className="mt-1 block text-xs text-ink-muted">Un e-mail d&apos;invitation y part : la personne choisit son mot de passe (lien valable 7 jours).</span>
          </label>
        </>
      )}
      <fieldset>
        <legend className="etiquette">Accès *</legend>
        <div className="rounded-md border border-line p-2 text-sm">
          {donnees.profils.map((p) => (
            <label key={p.id} className="flex items-center gap-2 py-1">
              <input type="checkbox" disabled={soiMeme} checked={f.profilIds.has(p.id)} onChange={() => basculer("profilIds", p.id)} />
              <span>{p.libelle}</span>
            </label>
          ))}
        </div>
        <span className="mt-1 block text-xs text-ink-muted">
          {soiMeme ? "Vous ne pouvez pas changer vos propres accès." : "Cochez ce que la personne peut voir (stats, configuration, commissions, photos…) : chaque case est définie par Selfizee."}
        </span>
      </fieldset>
      <div>
        <span className="etiquette">Lieux visibles</span>
        <div className="max-h-56 overflow-y-auto rounded-md border border-line p-2 text-sm">
          {donnees.lieux.map((l) => (
            <label key={l.id} className="flex items-center gap-2 py-1">
              <input type="checkbox" checked={f.lieuIds.has(l.id)} onChange={() => basculer("lieuIds", l.id)} />
              <span>{l.enseigne}</span>
              {l.ville && <span className="text-xs text-ink-muted">{l.ville}</span>}
            </label>
          ))}
          {!donnees.lieux.length && <p className="py-2 text-xs text-ink-muted">L&apos;entreprise n&apos;a encore aucun lieu.</p>}
        </div>
        <span className="mt-1 block text-xs text-ink-muted">Aucun coché : tous les lieux de l&apos;entreprise, y compris ceux ajoutés plus tard.</span>
      </div>
      {enregistrer.error && <p role="alert" className="text-sm text-bad">{enregistrer.error.message}</p>}
      <button className="bouton" disabled={enregistrer.isPending || (!soiMeme && !f.profilIds.size)}>{compte ? "Enregistrer" : enregistrer.isPending ? "Invitation…" : "Inviter"}</button>
    </form>
  );
}
