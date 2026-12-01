"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErreurApi } from "@/lib/api";
import { dateHeure, depuis } from "@/lib/format";
import { Gate } from "@/lib/perms";
import { Badge, Chargement, Erreur, Section, Vide } from "@/components/Etat";
import { Modale } from "@/components/Modale";

// Connexion MQTT d'une borne (document de Sébastien « Broker MQTT Selfizee » du 30/11/2026), première livraison :
// comptes de la borne, de son agent et de son routeur, état en direct, derniers événements. Pas encore de commandes.
// Le mot de passe d'un compte n'est affiché qu'une fois : la Régie ne le garde pas.

type TypeAppareil = "BORNE" | "AGENT" | "ROUTEUR" | "CABINE";

export interface CompteMqtt {
  id: number;
  compte: string;
  type: TypeAppareil;
  actif: boolean;
  creeLe: string;
  motDePasseLe: string;
  desactiveLe: string | null;
}

export interface EtatAppareil {
  cle: string;
  type: TypeAppareil;
  identifiant: string;
  borneId: number | null;
  enLigne: boolean;
  etat: Record<string, unknown> | null;
  telemetrie: Record<string, unknown> | null;
  etatRecuLe: string | null;
  telemetrieRecueLe: string | null;
}

interface MqttBorne {
  actif: boolean;
  broker: string | null;
  comptes: CompteMqtt[];
  etats: EtatAppareil[];
  evenements: { id: string; type: TypeAppareil; contenu: Record<string, unknown>; recuLe: string }[];
}

const APPAREILS: { type: "borne" | "agent" | "routeur"; cle: TypeAppareil; libelle: string; aide: string }[] = [
  { type: "agent", cle: "AGENT", libelle: "Agent (service Windows)", aide: "Le filet de sécurité : il tourne même quand l'appli plante." },
  { type: "borne", cle: "BORNE", libelle: "Application de la borne", aide: "État de la séance, de l'imprimante, du terminal." },
  { type: "routeur", cle: "ROUTEUR", libelle: "Routeur 4G / Wi-Fi", aide: "Source internet, signal, data consommée." },
];

const EVENEMENTS: Record<string, string> = {
  appli_tombee: "Appli tombée",
  appli_relancee: "Appli relancée",
  appli_plante_en_boucle: "Appli qui plante en boucle",
  appli_stable: "Appli de nouveau stable",
  windows_redemarre: "Windows redémarré",
  mode_atelier: "Passage en mode atelier",
  mode_animation: "Retour en mode animation",
};

const texte = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null);

/** Résumé lisible de l'état publié (agent ou borne) ; les autres champs restent dans le détail brut */
function resumeEtat(e: Record<string, unknown>): string[] {
  const l: string[] = [];
  if (texte(e.mode)) l.push(e.mode === "atelier" ? "mode atelier" : "mode animation");
  if (texte(e.statut)) l.push(`statut ${e.statut}`);
  if (texte(e.appli)) l.push(e.appli === "lancee" ? `appli lancée${texte(e.appli_depuis) ? ` ${depuis(e.appli_depuis as string)}` : ""}` : "appli arrêtée");
  if (typeof e.redemarrages_derniere_heure === "number" && e.redemarrages_derniere_heure > 0)
    l.push(`${e.redemarrages_derniere_heure} redémarrage${e.redemarrages_derniere_heure > 1 ? "s" : ""} de l'appli sur l'heure`);
  if (texte(e.demarre_le)) l.push(`Windows démarré ${depuis(e.demarre_le as string)}`);
  if (typeof e.disque_libre_go === "number") l.push(`${e.disque_libre_go} Go libres`);
  if (typeof e.cpu_pct === "number") l.push(`processeur ${e.cpu_pct} %`);
  if (e.secteur === false) l.push("sur batterie");
  const reseau = e.reseau as Record<string, unknown> | undefined;
  if (reseau && texte(reseau.source)) l.push(`${reseau.source === "4g" ? "4G" : "Wi-Fi"}${typeof reseau.signal === "number" ? ` (${reseau.signal} dBm)` : ""}`);
  if (texte(e.logiciel_version) ?? texte(e.version)) l.push(`version ${texte(e.logiciel_version) ?? texte(e.version)}`);
  return l;
}

export function ConnexionMqtt({ borneId }: { borneId: number }) {
  const client = useQueryClient();
  const { data, error } = useQuery({ queryKey: ["borne", borneId, "mqtt"], queryFn: () => api<MqttBorne>(`/bornes/${borneId}/mqtt`), refetchInterval: 30_000 });
  const [secret, setSecret] = useState<{ compte: string; motDePasse: string; broker: string | null } | null>(null);
  const action = useMutation({
    mutationFn: ({ chemin, corps }: { chemin: string; corps?: unknown }) =>
      api<{ compte: string; motDePasse?: string; broker?: string | null }>(chemin, { method: "POST", json: corps ?? {} }),
    onSuccess: (r) => {
      if (r.motDePasse) setSecret({ compte: r.compte, motDePasse: r.motDePasse, broker: r.broker ?? null });
      client.invalidateQueries({ queryKey: ["borne", borneId, "mqtt"] });
    },
  });
  const inactif = action.error instanceof ErreurApi && action.error.status === 503;

  return (
    <Section titre="Connexion MQTT">
      {error && <Erreur erreur={error} />}
      {!data && !error && <Chargement />}
      {data && (
        <div className="space-y-4 text-sm">
          {!data.actif && <p className="text-ink-2">MQTT pas encore configuré : l&apos;état en direct et la création des comptes arriveront quand le broker sera en service.</p>}
          <ul className="grid gap-3 lg:grid-cols-3">
            {APPAREILS.map((a) => {
              const compte = data.comptes.find((c) => c.type === a.cle);
              const etat = data.etats.find((e) => e.type === a.cle);
              return (
                <li key={a.cle} className="rounded-lg border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{a.libelle}</span>
                    {etat ? <Badge ton={etat.enLigne ? "ok" : "crit"}>{etat.enLigne ? "En ligne" : "Hors ligne"}</Badge> : <Badge ton="neutre">Jamais connecté</Badge>}
                  </div>
                  <p className="text-xs text-ink-muted">{a.aide}</p>
                  {etat?.etatRecuLe && <p className="mt-1 text-xs text-ink-2">{etat.enLigne ? "État reçu" : "Coupé"} {depuis(etat.etatRecuLe)}</p>}
                  {etat?.etat && etat.enLigne && resumeEtat(etat.etat).length > 0 && <p className="mt-1 text-xs">{resumeEtat(etat.etat).join(" · ")}</p>}
                  <div className="mt-2 border-t border-line pt-2 text-xs">
                    {compte ? (
                      <>
                        <span className="font-mono">{compte.compte}</span>
                        {!compte.actif && <Badge ton="warn">Désactivé</Badge>}
                        <span className="block text-ink-muted">mot de passe du {dateHeure(compte.motDePasseLe)}</span>
                        <Gate perm="mqtt.manage">
                          <span className="mt-1 flex flex-wrap gap-3">
                            <button
                              type="button"
                              className="text-accent hover:underline disabled:opacity-50"
                              disabled={action.isPending}
                              onClick={() =>
                                confirm(`Nouveau mot de passe pour ${compte.compte} ? L'ancien ne marchera plus : il faudra poser le nouveau sur l'appareil.`) &&
                                action.mutate({ chemin: `/mqtt/comptes/${compte.id}/reinitialiser` })
                              }
                            >
                              Réinitialiser le mot de passe
                            </button>
                            <button
                              type="button"
                              className={`${compte.actif ? "text-bad" : "text-accent"} hover:underline disabled:opacity-50`}
                              disabled={action.isPending}
                              onClick={() =>
                                (compte.actif ? confirm(`Désactiver ${compte.compte} ? L'appareil ne pourra plus se connecter.`) : true) &&
                                action.mutate({ chemin: `/mqtt/comptes/${compte.id}/${compte.actif ? "desactiver" : "reactiver"}` })
                              }
                            >
                              {compte.actif ? "Désactiver" : "Réactiver"}
                            </button>
                          </span>
                        </Gate>
                      </>
                    ) : (
                      <Gate perm="mqtt.manage" fallback={<span className="text-ink-muted">Pas de compte MQTT</span>}>
                        <button
                          type="button"
                          className="bouton-second !py-1 text-xs"
                          disabled={action.isPending || !data.actif}
                          onClick={() => action.mutate({ chemin: `/bornes/${borneId}/mqtt/comptes`, corps: { type: a.type } })}
                        >
                          Créer le compte
                        </button>
                      </Gate>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {inactif ? <p className="text-warn-ink">MQTT pas encore configuré.</p> : action.error && <Erreur erreur={action.error} />}

          <div>
            <h3 className="mb-1 text-xs font-medium text-ink-2">Derniers événements</h3>
            {data.evenements.length ? (
              <ul className="divide-y divide-line">
                {data.evenements.slice(0, 20).map((e) => {
                  const type = texte(e.contenu.type) ?? "événement";
                  return (
                    <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                      <span className="tabular text-xs text-ink-2">{dateHeure(texte(e.contenu.le) ?? e.recuLe)}</span>
                      <span className={type === "appli_plante_en_boucle" ? "font-medium text-bad" : ""}>{EVENEMENTS[type] ?? type}</span>
                      <span className="text-xs text-ink-muted">{e.type === "AGENT" ? "agent" : e.type === "BORNE" ? "appli" : "routeur"}</span>
                      {texte(e.contenu.message) && <span className="text-xs text-ink-2">{texte(e.contenu.message)}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Vide>Aucun événement reçu.</Vide>
            )}
          </div>
        </div>
      )}

      <Modale titre="Compte MQTT créé" ouverte={secret !== null} onFermer={() => setSecret(null)}>
        {secret && <MotDePasseUneFois {...secret} onFermer={() => setSecret(null)} />}
      </Modale>
    </Section>
  );
}

function MotDePasseUneFois({ compte, motDePasse, broker, onFermer }: { compte: string; motDePasse: string; broker: string | null; onFermer: () => void }) {
  const [copie, setCopie] = useState(false);
  return (
    <div className="space-y-3 text-sm">
      <p className="rounded-md bg-warn-bg p-2 text-warn-ink">
        Notez ce mot de passe maintenant : <strong>il ne sera plus affiché</strong>. Rangez-le dans le gestionnaire de mots de passe et posez-le
        sur l&apos;appareil à sa préparation.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {broker && (
          <>
            <dt className="text-ink-2">Broker</dt>
            <dd className="font-mono">{broker}</dd>
          </>
        )}
        <dt className="text-ink-2">Compte</dt>
        <dd className="font-mono">{compte}</dd>
        <dt className="text-ink-2">Mot de passe</dt>
        <dd className="break-all font-mono">{motDePasse}</dd>
      </dl>
      <div className="flex gap-2">
        <button
          type="button"
          className="bouton-second"
          onClick={() =>
            navigator.clipboard
              .writeText(motDePasse)
              .then(() => setCopie(true))
              .catch(() => setCopie(false))
          }
        >
          {copie ? "Copié" : "Copier le mot de passe"}
        </button>
        <button type="button" className="bouton" onClick={onFermer}>
          J&apos;ai noté le mot de passe
        </button>
      </div>
    </div>
  );
}
