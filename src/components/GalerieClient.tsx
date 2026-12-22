"use client";

import { useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type GalerieClientVue } from "@/lib/api";
import { usePerm } from "@/lib/perms";
import { Badge, Chargement, Erreur } from "@/components/Etat";
import { Modale } from "@/components/Modale";
import { dateHeure, depuis, jour, nombre } from "@/lib/format";

// Galerie client d'un événement (galerie.selfizee.fr, demande du 22/12/2026, maquette galerie-client-v1) : dans la
// galerie de la Régie, dès qu'un événement est choisi. On crée la galerie, on copie le lien et le code d'accès, on
// règle la date de fin, on la désactive, on la partage par e-mail. Admin et commercial pour l'instant (droit
// medias.galerie_partager), sur les lieux de leur périmètre.

type Sorte = "evenement" | "booth";
type Reponse = { galerie: GalerieClientVue | null };

const aujourdhui = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
const pluriel = (n: number, mot: string) => `${nombre(n)} ${mot}${n > 1 ? "s" : ""}`;
const ADRESSE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const MAX_DESTINATAIRES = 20;

export function GalerieClient({ sorte, id }: { sorte: Sorte; id: number }) {
  const peut = usePerm("medias.galerie_partager");
  return peut ? <Bloc sorte={sorte} id={id} /> : null;
}

function Bloc({ sorte, id }: { sorte: Sorte; id: number }) {
  const client = useQueryClient();
  const cle = ["galerie-client", sorte, id];
  const chemin = `/galeries/${sorte}/${id}`;
  const lecture = useQuery({ queryKey: cle, queryFn: () => api<Reponse>(chemin) });
  const [partage, setPartage] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [copie, setCopie] = useState<"lien" | "code" | null>(null);

  const garder = (r: Reponse) => client.setQueryData(cle, r);
  const creer = useMutation({ mutationFn: () => api<Reponse>(chemin, { method: "POST" }), onSuccess: garder });
  const regler = useMutation({
    mutationFn: (r: { finLe?: string | null; active?: boolean }) => api<Reponse>(chemin, { method: "PATCH", json: r }),
    onSuccess: garder,
  });
  const renouveler = useMutation({
    mutationFn: () => api<Reponse>(`${chemin}/renouveler`, { method: "POST" }),
    onSuccess: (r) => {
      garder(r);
      setInfo("Nouveau lien et nouveau code créés : les anciens ne marchent plus.");
    },
  });

  const copier = (quoi: "lien" | "code", texte: string) =>
    navigator.clipboard.writeText(texte).then(
      () => {
        setCopie(quoi);
        setTimeout(() => setCopie(null), 2000);
      },
      () => setCopie(null)
    );

  const erreur = lecture.error ?? creer.error ?? regler.error ?? renouveler.error;
  const g = lecture.data?.galerie;

  return (
    <section className="carte space-y-3 p-4" aria-label="Galerie client">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Galerie client</h2>
        {g && (!g.active ? <Badge ton="crit">Désactivée</Badge> : !g.ouverte ? <Badge ton="warn">Date de fin passée</Badge> : <Badge ton="ok">Active</Badge>)}
      </div>
      <p className="text-sm text-ink-2">
        Toutes les photos et vidéos de l&apos;événement, payées ou non, sur {g ? new URL(g.lien).host : "une page publique"}. Le lien ouvre la
        galerie directement ; le code sert à qui tape l&apos;adresse.
      </p>

      {lecture.isPending ? (
        <Chargement />
      ) : g === null ? (
        <button type="button" className="bouton" disabled={creer.isPending} onClick={() => creer.mutate()}>
          {creer.isPending ? "Création…" : "Créer la galerie client"}
        </button>
      ) : g ? (
        <>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr] sm:items-center">
            <dt className="text-ink-2">Lien</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="break-all font-mono text-xs">{g.lien}</span>
              <button type="button" className="bouton-second h-7 px-2.5 text-xs" onClick={() => copier("lien", g.lien)}>
                {copie === "lien" ? "Copié" : "Copier"}
              </button>
            </dd>
            <dt className="text-ink-2">Code d&apos;accès</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold tracking-wider">{g.code}</span>
              <button type="button" className="bouton-second h-7 px-2.5 text-xs" onClick={() => copier("code", g.code)}>
                {copie === "code" ? "Copié" : "Copier"}
              </button>
            </dd>
            <dt className="text-ink-2">Disponible jusqu&apos;au</dt>
            <dd>
              {/* Nouvelle clé quand la date change ailleurs : le champ repart de la valeur enregistrée */}
              <DateFin key={g.finLe ?? ""} finLe={g.finLe} enCours={regler.isPending} enregistrer={(finLe) => regler.mutate({ finLe })} />
            </dd>
            <dt className="text-ink-2">Fréquentation</dt>
            <dd>
              {pluriel(g.visites, "visite")} · {pluriel(g.telechargements, "téléchargement")}
              {g.derniereVisite && <span className="text-ink-muted"> · dernière visite {depuis(g.derniereVisite)}</span>}
            </dd>
          </dl>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="bouton"
              disabled={!g.ouverte}
              title={g.ouverte ? undefined : "Réactivez la galerie, ou reculez sa date de fin, avant de la partager"}
              onClick={() => {
                setInfo(null);
                setPartage(true);
              }}
            >
              Partager par e-mail
            </button>
            <a href={g.lien} target="_blank" rel="noopener noreferrer" className="bouton-second">
              Ouvrir la galerie <span aria-hidden>↗</span>
            </a>
            <button
              type="button"
              className="bouton-second"
              disabled={renouveler.isPending}
              onClick={() =>
                confirm("Créer un nouveau lien et un nouveau code ? Les anciens ne marcheront plus : il faudra renvoyer la galerie à ceux qui l'ont reçue.") &&
                renouveler.mutate()
              }
            >
              Nouveau lien et code
            </button>
            {g.active ? (
              <button
                type="button"
                className="bouton-second text-crit-ink"
                disabled={regler.isPending}
                onClick={() =>
                  confirm("Désactiver le lien ? La galerie ne s'ouvrira plus, ni par le lien ni par le code. Vous pourrez la réactiver.") &&
                  regler.mutate({ active: false })
                }
              >
                Désactiver le lien
              </button>
            ) : (
              <button type="button" className="bouton-second" disabled={regler.isPending} onClick={() => regler.mutate({ active: true })}>
                Réactiver le lien
              </button>
            )}
          </div>

          {info && <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok-ink">{info}</p>}
          {g.envois.length > 0 && (
            <ul className="space-y-1 text-xs text-ink-2">
              {g.envois.map((e) => (
                <li key={e.id}>
                  Envoyé le {dateHeure(e.envoyeLe)} à {e.destinataires.join(", ")}
                  {e.par && ` par ${e.par}`}
                  {e.erreur && <span className="text-crit-ink"> · échec : {e.erreur}</span>}
                </li>
              ))}
            </ul>
          )}

          <Modale titre="Partager la galerie par e-mail" ouverte={partage} onFermer={() => setPartage(false)} large>
            <Partage
              galerie={g}
              chemin={chemin}
              onEnvoye={(r, n, echecs) => {
                garder({ galerie: r });
                setPartage(false);
                setInfo(echecs ? `Envoyé, mais ${pluriel(echecs, "adresse")} n'a pas reçu le mail (détail ci-dessous).` : `Envoyé à ${pluriel(n, "adresse")}.`);
              }}
              onFermer={() => setPartage(false)}
            />
          </Modale>
        </>
      ) : null}

      {erreur && <Erreur erreur={erreur} />}
    </section>
  );
}

/** Date de fin : enregistrée sur demande (un champ date envoie des valeurs partielles pendant la saisie au clavier). */
function DateFin({ finLe, enCours, enregistrer }: { finLe: string | null; enCours: boolean; enregistrer: (finLe: string | null) => void }) {
  const [valeur, setValeur] = useState(finLe ?? "");
  const change = valeur !== (finLe ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="champ max-w-44" min={aujourdhui()} value={valeur} onChange={(e) => setValeur(e.target.value)} aria-label="Dernier jour de la galerie" />
      {change && (
        <button type="button" className="bouton-second h-8 px-2.5 text-xs" disabled={enCours} onClick={() => enregistrer(valeur || null)}>
          Enregistrer
        </button>
      )}
      {!change && finLe && (
        <button type="button" className="bouton-second h-8 px-2.5 text-xs" disabled={enCours} onClick={() => enregistrer(null)}>
          Sans date de fin
        </button>
      )}
      <span className="text-xs text-ink-muted">
        {finLe
          ? `Fermée après le ${jour(finLe)} ; les visiteurs voient la date dans les 7 derniers jours.`
          : "Vide : tant que les photos sont conservées (90 jours chacune)."}
      </span>
    </div>
  );
}

function Partage({
  galerie: g,
  chemin,
  onEnvoye,
  onFermer,
}: {
  galerie: GalerieClientVue;
  chemin: string;
  onEnvoye: (g: GalerieClientVue, destinataires: number, echecs: number) => void;
  onFermer: () => void;
}) {
  const [destinataires, setDestinataires] = useState<string[]>([]);
  const [saisie, setSaisie] = useState("");
  const [refusee, setRefusee] = useState<string | null>(null);
  const [message, setMessage] = useState(g.messageParDefaut);
  const [copie, setCopie] = useState(true);

  const envoyer = useMutation({
    mutationFn: () =>
      api<{ galerie: GalerieClientVue; echecs: number }>(`${chemin}/envois`, { method: "POST", json: { destinataires: avecSaisie(), message, copie } }),
    onSuccess: (r) => onEnvoye(r.galerie, avecSaisie().length, r.echecs),
  });

  /** Ajoute les adresses tapées ou collées ; une adresse invalide reste dans le champ, signalée. */
  function ajouter(texte: string) {
    const morceaux = texte.split(/[\s,;]+/).map((m) => m.trim().toLowerCase()).filter(Boolean);
    const bonnes = morceaux.filter((m) => ADRESSE.test(m));
    const mauvaises = morceaux.filter((m) => !ADRESSE.test(m));
    const liste = [...new Set([...destinataires, ...bonnes])].slice(0, MAX_DESTINATAIRES);
    setDestinataires(liste);
    setSaisie(mauvaises.join(" "));
    setRefusee(mauvaises.length ? `Adresse invalide : ${mauvaises.join(", ")}` : null);
  }
  // Adresse tapée sans Entrée avant « Envoyer » : prise aussi
  const avecSaisie = () => (saisie.trim() && ADRESSE.test(saisie.trim().toLowerCase()) ? [...new Set([...destinataires, saisie.trim().toLowerCase()])] : destinataires);

  const touche = (e: KeyboardEvent<HTMLInputElement>) => {
    if (["Enter", ",", ";", " "].includes(e.key)) {
      e.preventDefault();
      ajouter(saisie);
    } else if (e.key === "Backspace" && !saisie && destinataires.length) {
      setDestinataires(destinataires.slice(0, -1));
    }
  };
  const coller = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    ajouter(`${saisie} ${e.clipboardData.getData("text")}`);
  };

  const pret = avecSaisie().length > 0 && message.trim().length > 0 && !envoyer.isPending;
  const paragraphes = message.trim().split(/\n{2,}/);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block">
            <span className="etiquette">Destinataires</span>
            <span className="champ flex min-h-10 flex-wrap items-center gap-1.5 py-1.5">
              {destinataires.map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pr-1 pl-2.5 text-xs">
                  {d}
                  <button
                    type="button"
                    className="rounded-full px-1 text-ink-muted hover:text-ink"
                    aria-label={`Retirer ${d}`}
                    onClick={() => setDestinataires(destinataires.filter((x) => x !== d))}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                type="email"
                className="min-w-40 flex-1 bg-transparent text-sm outline-none"
                placeholder={destinataires.length ? "" : "Adresse, puis Entrée"}
                value={saisie}
                disabled={destinataires.length >= MAX_DESTINATAIRES}
                onChange={(e) => {
                  setSaisie(e.target.value);
                  setRefusee(null);
                }}
                onKeyDown={touche}
                onPaste={coller}
                onBlur={() => saisie.trim() && ajouter(saisie)}
              />
            </span>
          </label>
          {refusee && <p className="text-xs text-crit-ink">{refusee}</p>}
          <p className="text-xs text-ink-muted">Un mail par adresse : aucun destinataire ne voit les autres. {MAX_DESTINATAIRES} adresses au plus.</p>
          <label className="block">
            <span className="etiquette">Message</span>
            <textarea className="champ min-h-48" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <p className="text-xs text-ink-muted">Le lien et le code d&apos;accès sont ajoutés au mail automatiquement.</p>
        </div>

        <div>
          <span className="etiquette">Aperçu du mail</span>
          <div className="overflow-hidden rounded-md border border-line">
            <p className="border-b border-line px-3 py-2 text-xs text-ink-2">
              <strong>Objet :</strong> {g.sujet} · <strong>De :</strong> Selfizee
            </p>
            <div className="bg-[#0f0918] px-5 py-6 text-center text-[#f7f1ff]">
              <p className="text-xl leading-tight font-black text-[#ffe14d] uppercase [text-shadow:3px_3px_0_#ff3da8]">Vos photos sont en ligne.</p>
              <div className="mt-4 space-y-2 text-left text-sm leading-relaxed">
                {paragraphes.map((p, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {p}
                  </p>
                ))}
              </div>
              <span className="mt-4 inline-block rounded-full border-b-4 border-[#b89a00] bg-[#ffe14d] px-5 py-2.5 text-xs font-bold text-[#1b1300] uppercase">
                Voir la galerie
              </span>
              <div className="mt-4 rounded-xl bg-[#2b1d44] px-4 py-3">
                <p className="text-xs text-[#cbbfe0]">Code d&apos;accès, si on vous le demande</p>
                <p className="mt-1 font-mono text-lg font-black tracking-[0.2em] text-[#ffe14d]">{g.code}</p>
                {g.finLe && <p className="mt-1 text-xs text-[#cbbfe0]">Disponible jusqu&apos;au {jour(g.finLe)}.</p>}
              </div>
            </div>
          </div>
        </div>
      </div>

      {envoyer.error && <Erreur erreur={envoyer.error} />}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
        <label className="mr-auto flex items-center gap-2 text-sm">
          <input type="checkbox" checked={copie} onChange={(e) => setCopie(e.target.checked)} />
          M&apos;envoyer une copie
        </label>
        <button type="button" className="bouton-second" onClick={onFermer}>
          Annuler
        </button>
        <button type="button" className="bouton" disabled={!pret} onClick={() => envoyer.mutate()}>
          {envoyer.isPending ? "Envoi…" : "Envoyer"}
        </button>
      </div>
    </div>
  );
}
