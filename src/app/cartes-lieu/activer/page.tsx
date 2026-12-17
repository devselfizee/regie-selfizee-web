"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { dateHeure, euros, jour } from "@/lib/format";
import { PageGuard, useDroits } from "@/lib/perms";
import { Badge, EnTete, Erreur } from "@/components/Etat";
import { ETATS, type Carte } from "@/components/CartesLieu";
import { EFFETS } from "@/components/cartesLieuCommun";

// « Activer une carte » (avenant « gestion des cartes » du 07/12/2026, § 4, mode B) : le personnel du lieu vend la carte
// au comptoir et l'active devant le client, depuis son téléphone. Il tape le numéro imprimé au dos (SZ-004127) ou scanne
// le QR code. Un compte client ne trouve que les cartes de ses lieux. Consulter et désactiver (carte perdue) aussi.

// BarcodeDetector : Chrome et Edge sur Android ; ailleurs (iPhone), la saisie du numéro reste possible
interface Detecteur {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetecteurConstructeur = new (o: { formats: string[] }) => Detecteur;
const sansAbonnement = () => () => {};
const detecteurDisponible = () => typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

export default function PageActiverCarte() {
  return (
    <PageGuard perm={["cartes_lieu.activer", "cartes_lieu.edit"]}>
      <ActiverCarte />
    </PageGuard>
  );
}

function ActiverCarte() {
  const client = useQueryClient();
  const a = useDroits();
  const champ = useRef<HTMLInputElement>(null);
  const [saisie, setSaisie] = useState("");
  const [scan, setScan] = useState(false);
  // Connu seulement dans le navigateur (faux au rendu serveur)
  const scanPossible = useSyncExternalStore(sansAbonnement, detecteurDisponible, () => false);

  const trouver = useMutation({
    mutationFn: async (q: string) => {
      const { id } = await api<{ id: number }>(`/cartes-lieu/trouver${qs({ q })}`);
      return api<Carte & { activeePar: { prenom: string | null; nom: string | null } | null }>(`/cartes-lieu/${id}`);
    },
  });
  const c = trouver.data;
  const activer = useMutation({
    mutationFn: (id: number) => api<{ numero: string; creditCents: number; soldeCents: number }>(`/cartes-lieu/${id}/activer`, { method: "POST" }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      if (c) trouver.mutate(String(c.numero));
    },
  });
  const desactiver = useMutation({
    mutationFn: (id: number) => api(`/cartes-lieu/${id}/desactiver`, { method: "POST", json: { actif: false } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["cartes-lieu"] });
      if (c) trouver.mutate(String(c.numero));
    },
  });

  const chercher = (q: string) => {
    if (!q.trim()) return;
    activer.reset();
    desactiver.reset();
    trouver.mutate(q.trim());
  };
  const suivante = () => {
    setSaisie("");
    trouver.reset();
    activer.reset();
    desactiver.reset();
    champ.current?.focus();
  };

  return (
    <div className="mx-auto max-w-xl">
      <EnTete titre="Activer une carte" sousTitre="Carte vendue au comptoir : tapez le numéro imprimé au dos, ou scannez son QR code. Sa valeur est créditée à l'activation." />

      <form
        className="carte space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          chercher(saisie);
        }}
      >
        <label className="block">
          <span className="etiquette">Numéro de la carte ou lien du QR code</span>
          <input
            ref={champ}
            className="champ font-mono text-lg"
            autoFocus
            autoComplete="off"
            placeholder="SZ-004127"
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="bouton" disabled={trouver.isPending || !saisie.trim()}>{trouver.isPending ? "Recherche…" : "Chercher"}</button>
          {scanPossible && !scan && <button type="button" className="bouton-second" onClick={() => setScan(true)}>Scanner le QR code</button>}
        </div>
        {scan && (
          <Scanner
            onLu={(v) => {
              setScan(false);
              setSaisie(v);
              chercher(v);
            }}
            onFermer={() => setScan(false)}
          />
        )}
        {trouver.error && <Erreur erreur={trouver.error} />}
      </form>

      {c && (
        <div className="carte mt-4 space-y-3 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xl font-semibold">{c.numero}</span>
            <Badge ton={ETATS[c.etat].ton}>{ETATS[c.etat].libelle}</Badge>
            {c.effet === "DEBITE" && c.etat !== "a_activer" && <span className="ml-auto text-2xl font-semibold tabular">{euros(c.soldeCents)}</span>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-ink-2">Lieu</dt><dd>{c.lieu?.enseigne ?? "Aucun"}</dd>
            <dt className="text-ink-2">Effet</dt><dd>{EFFETS[c.effet]}</dd>
            {c.activationRequise && c.effet === "DEBITE" && (
              <>
                <dt className="text-ink-2">Valeur</dt>
                <dd>{euros(c.valeurActivationCents)} {c.activeeLe ? "créditée à l'activation" : "créditée quand vous l'activez"}</dd>
              </>
            )}
            {c.activeeLe && (<><dt className="text-ink-2">Activée</dt><dd>le {dateHeure(c.activeeLe)}{c.activeePar && ` par ${[c.activeePar.prenom, c.activeePar.nom].filter(Boolean).join(" ")}`}</dd></>)}
            <dt className="text-ink-2">Valable jusqu&apos;au</dt>
            <dd>{c.finValidite ? jour(c.finValidite) : c.validite ? "pas encore commencée" : "sans limite"}</dd>
          </dl>

          {activer.data && (
            <p className="rounded-md bg-ok-bg p-3 font-medium text-ok-ink">
              Carte {activer.data.numero} activée{activer.data.creditCents ? ` : ${euros(activer.data.creditCents)} crédités` : ""}. Elle marche dès maintenant aux bornes du lieu.
            </p>
          )}
          {c.etat === "a_activer" && !activer.data && (
            <button type="button" className="bouton w-full !py-3 text-base" disabled={activer.isPending} onClick={() => activer.mutate(c.id)}>
              {activer.isPending ? "Activation…" : `Activer${c.effet === "DEBITE" && c.valeurActivationCents ? ` (${euros(c.valeurActivationCents)})` : ""}`}
            </button>
          )}
          {c.etat !== "a_activer" && !activer.data && (
            <p className="text-ink-2">
              {c.etat === "stock" ? "Cette carte n'est confiée à aucun lieu : elle ne peut pas être activée."
                : c.etat === "desactivee" ? "Cette carte est désactivée."
                : !c.activationRequise ? "Cette carte n'a pas besoin d'être activée : elle marche déjà aux bornes du lieu."
                : "Cette carte est déjà activée."}
            </p>
          )}
          {activer.error && <Erreur erreur={activer.error} />}

          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <button type="button" className="bouton-second" onClick={suivante}>Carte suivante</button>
            {a("cartes_lieu.edit") && !c.desactiveLe && c.lieu && (
              <button
                type="button"
                className="bouton-second text-bad"
                disabled={desactiver.isPending}
                onClick={() => confirm(`Désactiver la carte ${c.numero} ? Les bornes la refuseront (carte perdue ou volée).`) && desactiver.mutate(c.id)}
              >
                Désactiver (carte perdue)
              </button>
            )}
          </div>
          {desactiver.error && <Erreur erreur={desactiver.error} />}
        </div>
      )}
    </div>
  );
}

/** Caméra arrière et lecture du QR code (BarcodeDetector), arrêtée dès qu'un code est lu ou à la fermeture */
function Scanner({ onLu, onFermer }: { onLu: (valeur: string) => void; onFermer: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const lu = useRef(onLu);
  useEffect(() => {
    lu.current = onLu;
  });
  useEffect(() => {
    let flux: MediaStream | null = null;
    let minuterie: ReturnType<typeof setInterval> | undefined;
    let fini = false;
    const Constructeur = (window as unknown as { BarcodeDetector: DetecteurConstructeur }).BarcodeDetector;
    const detecteur = new Constructeur({ formats: ["qr_code"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then((f) => {
        flux = f;
        if (fini || !video.current) return f.getTracks().forEach((t) => t.stop());
        video.current.srcObject = f;
        void video.current.play();
        minuterie = setInterval(async () => {
          if (!video.current || video.current.readyState < 2) return;
          const codes = await detecteur.detect(video.current).catch(() => []);
          if (codes[0]?.rawValue && !fini) {
            fini = true;
            lu.current(codes[0].rawValue);
          }
        }, 300);
      })
      .catch(() => setErreur("Caméra indisponible : autorisez-la dans le navigateur, ou tapez le numéro de la carte."));
    return () => {
      fini = true;
      clearInterval(minuterie);
      flux?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="space-y-2">
      {erreur ? <p className="text-sm text-bad">{erreur}</p> : <video ref={video} className="w-full rounded-md bg-black" muted playsInline />}
      <button type="button" className="bouton-second" onClick={onFermer}>Fermer la caméra</button>
    </div>
  );
}
