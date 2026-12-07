"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { keycloak } from "@/lib/auth";
import { useMoi } from "@/lib/session";
import { EnTete, Erreur, Section } from "@/components/Etat";

// « Mon compte » d'un client de la Régie (retour de Seb du 05/12) : dans la Régie, pas dans la console Keycloak.
// Prénom et nom : modifiés ici (l'API les écrit aussi dans Keycloak). E-mail : identifiant de connexion, non modifiable
// ici. Mot de passe : page Keycloak aux couleurs Selfizee (la Régie ne voit jamais les mots de passe), puis retour ici.

/** Accès lisibles d'après les droits du compte (une case cochée à l'invitation = un de ces accès) */
const ACCES: { droit: string; libelle: string }[] = [
  { droit: "ventes.view", libelle: "Statistiques et ventes" },
  { droit: "evenements.view", libelle: "Configuration" },
  { droit: "commissions.view", libelle: "Commissions" },
  { droit: "medias.view", libelle: "Photos" },
  { droit: "comptes_entreprise.manage", libelle: "Gestion des comptes de l'entreprise" },
];

export default function PageMonCompte() {
  const moi = useMoi();
  if (moi.compte !== "REGIE")
    return <Erreur erreur="Votre compte salarié se gère depuis le Hub Konitys (nom, e-mail, mot de passe)." />;
  return (
    <>
      <EnTete titre="Mon compte" sousTitre={moi.entreprise?.nom} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Identite />
        <Connexion />
        <MesAcces />
      </div>
    </>
  );
}

function Identite() {
  const moi = useMoi();
  const qc = useQueryClient();
  const [f, setF] = useState({ prenom: moi.prenom ?? "", nom: moi.nom ?? "" });
  const [enregistre, setEnregistre] = useState(false);
  const modifie = f.prenom.trim() !== (moi.prenom ?? "") || f.nom.trim() !== (moi.nom ?? "");
  const enregistrer = useMutation({
    mutationFn: () => api<{ prenom: string; nom: string }>("/utilisateurs/moi", { method: "PATCH", json: { prenom: f.prenom.trim(), nom: f.nom.trim() } }),
    onSuccess: async () => {
      // Nouveau jeton : il porte le nouveau nom (sinon la requête suivante recopierait l'ancien)
      await keycloak()?.updateToken(-1).catch(() => undefined);
      await qc.invalidateQueries({ queryKey: ["moi"] });
      setEnregistre(true);
    },
  });
  return (
    <Section titre="Mes informations">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setEnregistre(false);
          enregistrer.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="etiquette">Prénom *</span>
            <input className="champ" required maxLength={80} autoComplete="given-name" value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} />
          </label>
          <label className="block">
            <span className="etiquette">Nom *</span>
            <input className="champ" required maxLength={80} autoComplete="family-name" value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} />
          </label>
        </div>
        {enregistrer.error && <Erreur erreur={enregistrer.error} />}
        <div className="flex items-center gap-3">
          <button type="submit" className="bouton" disabled={!modifie || enregistrer.isPending}>
            {enregistrer.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
          {enregistre && !modifie && <span className="text-sm text-ink-muted">Enregistré.</span>}
        </div>
      </form>
    </Section>
  );
}

function Connexion() {
  const moi = useMoi();
  const kc = keycloak();
  return (
    <Section titre="Connexion">
      <div className="space-y-4 text-sm">
        <div>
          <span className="etiquette">Adresse e-mail (identifiant)</span>
          <p className="font-medium">{moi.email}</p>
          <p className="mt-1 text-xs text-ink-muted">Pour changer d&apos;adresse, demandez à l&apos;administrateur de votre entreprise ou à Selfizee.</p>
        </div>
        <div>
          <span className="etiquette">Mot de passe</span>
          <p className="mb-2 text-xs text-ink-muted">Vous choisissez le nouveau sur la page de connexion Selfizee, puis vous revenez ici.</p>
          <button
            type="button"
            className="bouton-second"
            disabled={!kc}
            onClick={() => kc?.login({ action: "UPDATE_PASSWORD", redirectUri: window.location.href })}
          >
            Changer mon mot de passe
          </button>
        </div>
      </div>
    </Section>
  );
}

function MesAcces() {
  const moi = useMoi();
  const droits = new Set(moi.droits ?? []);
  const acces = ACCES.filter((a) => droits.has(a.droit));
  return (
    <Section titre="Mes accès">
      <div className="space-y-3 text-sm">
        <div>
          <span className="etiquette">Ce que vous voyez</span>
          <p>{acces.length ? acces.map((a) => a.libelle).join(" · ") : "Aucun accès"}</p>
        </div>
        <div>
          <span className="etiquette">{moi.lieux.length > 1 ? "Vos lieux" : "Votre lieu"}</span>
          <p>{moi.lieux.length ? moi.lieux.map((l) => l.enseigne).join(" · ") : "Aucun lieu"}</p>
        </div>
        <p className="text-xs text-ink-muted">Vos accès et vos lieux sont choisis par l&apos;administrateur de votre entreprise ou par Selfizee.</p>
      </div>
    </Section>
  );
}
