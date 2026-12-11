"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { API_URL } from "@/lib/api";
import s from "./carte.module.css";

// Page de l'invité d'une carte du lieu (avenant « gestion des cartes » du 07/12/2026, § 5 ; maquette cartes-lieu-v1.html) :
// ouverte en scannant le QR code au dos de la carte, sans compte. Crédit, validité, passages, et quatre pages d'aide.
// Recharge en ligne (mode C) par Stripe Checkout, seulement si l'API la propose (Stripe configuré, carte qui débite) : la
// carte est créditée à la confirmation de Stripe, la page attend ensuite le crédit. Mentions légales et conditions de
// vente à ajouter dans « À propos » avant la mise en service (à fournir par l'exploitant).

const PUBLIC_URL = `${API_URL.replace(/\/api$/, "")}/public/v1/cartes`;
const CONTACT = "contact@selfizee.fr";

type Passage = { type: "photos" | "credit" | "retrait"; le: string; nb: number | null; montantCents: number | null };
type Carte =
  | { numero: string; etat: "a_activer"; lieu: string }
  | { numero: string; etat: "indisponible"; lieu: string }
  | {
      numero: string;
      etat: "active";
      lieu: string;
      effet: "DEBITE" | "OFFERT";
      soldeCents: number | null;
      valableJusquau: string | null;
      validite: string | null;
      /** forfaitRestant : photos restantes du forfait (mode F), vide sans forfait */
      offert: { plafondNuit: number | null; resteCeSoir: number | null; forfaitRestant?: number | null } | null;
      /** Où la carte marche : son lieu, les lieux de son groupe (lieuxGroupe), ou tous les lieux Selfizee */
      zone: "LIEU" | "GROUPE" | "RESEAU";
      lieuxGroupe: string[] | null;
      passages: Passage[];
      /** Mode C : packs de recharge en ligne ; absent si la recharge n'est pas proposée */
      recharge?: Recharge | null;
    };
type Pack = { id: number; libelle: string | null; prixCents: number; creditCents: number; populaire: boolean; photos: number; economie: number };
type Recharge = { prixPhotoCents: number; test: boolean; packs: Pack[] };
type Vue = "carte" | "comment" | "assistance" | "apropos" | "vieprivee";

const euros = (c: number) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const jour = (ymd: string) => ymd.split("-").reverse().join("/");
const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const photos = (n: number) => `${n} photo${n > 1 ? "s" : ""}`;

export default function PageCarte() {
  const { jeton } = useParams<{ jeton: string }>();
  const [carte, setCarte] = useState<Carte | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>("carte");
  // Retour de la page de paiement Stripe (?paiement=ok | annule)
  const [paiement, setPaiement] = useState<"ok" | "annule" | null>(null);

  useEffect(() => {
    let annule = false;
    const charger = () =>
      fetch(`${PUBLIC_URL}/${encodeURIComponent(jeton)}`)
        .then(async (r) => {
          const json = await r.json().catch(() => ({}));
          if (annule) return;
          if (r.ok) setCarte(json as Carte);
          else setErreur((json as { message?: string }).message ?? "On ne trouve pas cette carte. Scanne à nouveau le QR code au dos.");
        })
        .catch(() => !annule && setErreur("Pas de connexion. Réessaie dans un instant."));
    const retour = new URLSearchParams(window.location.search).get("paiement");
    const minuteries: ReturnType<typeof setTimeout>[] = [];
    const retourPaiement = retour === "ok" || retour === "annule" ? retour : null;
    if (retourPaiement) {
      window.history.replaceState(null, "", window.location.pathname);
      // Le crédit arrive par Stripe, en général en quelques secondes : la page se recharge un moment
      if (retourPaiement === "ok") for (let i = 1; i <= 8; i++) minuteries.push(setTimeout(charger, i * 3000));
    }
    charger().then(() => !annule && retourPaiement && setPaiement(retourPaiement));
    return () => {
      annule = true;
      minuteries.forEach(clearTimeout);
    };
  }, [jeton]);

  const aller = (v: Vue) => {
    setVue(v);
    window.scrollTo(0, 0);
  };

  return (
    <div className={s.page}>
      <main className={s.main}>
        <div className={s.top}>
          {/* eslint-disable-next-line @next/next/no-img-element -- logo fixe de 4 Ko */}
          <img src="/selfizee-logo.png" alt="Selfizee" width={165} height={28} />
        </div>

        {erreur && <div className={s.bloc}><p>{erreur}</p></div>}
        {!erreur && !carte && <div className={s.bloc}><p>Chargement de ta carte…</p></div>}

        {vue === "carte" && paiement === "ok" && (
          <div className={`${s.bloc} ${s.envoye}`} role="status">
            <h2>Paiement reçu, merci !</h2>
            <p>Ton crédit arrive sur ta carte dans quelques secondes. Tu reçois le reçu par e-mail si tu l&apos;as donné.</p>
          </div>
        )}
        {vue === "carte" && paiement === "annule" && (
          <div className={s.bloc} role="status"><p>Paiement annulé : rien n&apos;a été débité.</p></div>
        )}
        {carte && vue === "carte" && <VueCarte jeton={jeton} carte={carte} onAide={() => aller("assistance")} />}
        {vue === "comment" && <Comment carte={carte} />}
        {vue === "assistance" && <Assistance jeton={jeton} carte={carte} />}
        {vue === "apropos" && <APropos onAide={() => aller("assistance")} />}
        {vue === "vieprivee" && <ViePrivee />}

        {vue !== "carte" && carte && (
          <button type="button" className={`${s.bouton} ${s.clair}`} onClick={() => aller("carte")}>Retour à ma carte</button>
        )}

        <nav className={s.pied} aria-label="Aide">
          {([["comment", "Comment ça marche"], ["assistance", "Assistance"], ["apropos", "À propos"], ["vieprivee", "Vie privée"]] as const).map(([v, libelle]) => (
            <button key={v} type="button" aria-current={vue === v ? "page" : undefined} onClick={() => aller(v)}>{libelle}</button>
          ))}
        </nav>
      </main>
    </div>
  );
}

function Pass({ numero, children }: { numero: string; children?: ReactNode }) {
  return (
    <div className={s.pass}>
      <p className={s.passTitre}>Photo<br />Pass</p>
      <span className={s.poseMoi} aria-hidden>))) pose-moi</span>
      {children}
      <p className={s.numero}>{numero}</p>
    </div>
  );
}

function VueCarte({ jeton, carte, onAide }: { jeton: string; carte: Carte; onAide: () => void }) {
  if (carte.etat === "a_activer") {
    return (
      <>
        <Pass numero={carte.numero} />
        <div className={s.bloc}>
          <h2>Presque prête !</h2>
          <p>Cette carte doit être activée à l&apos;accueil de « {carte.lieu} ». Montre-la au personnel, ça prend quelques secondes.</p>
        </div>
      </>
    );
  }
  if (carte.etat === "indisponible") {
    return (
      <>
        <Pass numero={carte.numero} />
        <div className={s.bloc}>
          <h2>Carte inutilisable</h2>
          <p>Cette carte ne peut plus servir. Un souci ? <button type="button" className={s.lien} onClick={onAide}>Écris-nous</button>.</p>
        </div>
      </>
    );
  }
  const offert = carte.effet === "OFFERT";
  return (
    <>
      <Pass numero={carte.numero}>
        <div className={s.credit}>
          {offert ? (
            <>
              <span>Tes photos</span>
              {carte.offert?.forfaitRestant != null ? (
                <>
                  <b>{photos(carte.offert.forfaitRestant)}</b>
                  <small>{carte.offert.forfaitRestant > 0 ? "restantes sur ta carte" : "Forfait épuisé : les suivantes se paient au terminal"}</small>
                </>
              ) : (
                <>
                  <b>{carte.offert?.resteCeSoir != null ? `${photos(carte.offert.resteCeSoir)}` : "Offertes"}</b>
                  <small>{carte.offert?.resteCeSoir != null ? `restantes ce soir, sur ${carte.offert.plafondNuit}` : "Rien à payer"}</small>
                </>
              )}
            </>
          ) : (
            <>
              <span>Ton crédit</span>
              <b>{euros(carte.soldeCents ?? 0)}</b>
            </>
          )}
          {carte.valableJusquau && <small>valable jusqu&apos;au {jour(carte.valableJusquau)}</small>}
        </div>
      </Pass>

      {carte.recharge && <RechargerCarte jeton={jeton} recharge={carte.recharge} />}

      <div className={s.bloc}>
        <ol className={s.etapes}>
          <li><span><b>Fais tes photos</b>Installe-toi devant l&apos;appareil Selfizee de « {carte.lieu} » et choisis tes photos.</span></li>
          <li><span><b>Pose ta carte sur le terminal</b>{offert ? "Au moment de payer : tes photos sont incluses." : "Au moment de payer, comme une carte bancaire : le prix est retiré de ton crédit."}</span></li>
        </ol>
      </div>

      <div className={s.bloc}>
        <h2>Tes passages</h2>
        {carte.passages.length ? (
          <ul className={s.passages}>
            {carte.passages.map((p, i) => (
              <li key={i}>
                <span>
                  {p.type === "photos" ? photos(p.nb ?? 0) : p.type === "credit" ? "Carte chargée" : "Retrait"}
                  <small>{quand(p.le)}</small>
                </span>
                {p.montantCents != null && <span className={p.type === "credit" ? s.plus : s.moins}>{p.type === "credit" ? "+" : "−"}{euros(p.montantCents)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p>Pas encore de passage.</p>
        )}
      </div>

      <a className={s.bouton} href="/mes-photos">Voir mes photos</a>
      <p style={{ textAlign: "center", marginTop: 14 }}>
        <button type="button" className={s.lien} onClick={onAide}>Carte perdue ou un souci ?</button>
      </p>
    </>
  );
}

/**
 * Recharge en ligne (§ 5) : packs définis par Selfizee, nombre de photos et économie sur chaque tuile, prix d'une photo,
 * e-mail facultatif pour le reçu, ligne d'acceptation avant le paiement (pas de remboursement une fois le crédit utilisé).
 */
function RechargerCarte({ jeton, recharge }: { jeton: string; recharge: Recharge }) {
  const [choix, setChoix] = useState<number | null>(recharge.packs.find((p) => p.populaire)?.id ?? recharge.packs[0]?.id ?? null);
  const [email, setEmail] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const pack = recharge.packs.find((p) => p.id === choix) ?? null;
  const payer = async (e: FormEvent) => {
    e.preventDefault();
    if (!pack) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch(`${PUBLIC_URL}/${encodeURIComponent(jeton)}/recharge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId: pack.id, email: email.trim() }),
      });
      const json = (await r.json().catch(() => ({}))) as { url?: string; message?: string };
      if (r.ok && json.url) {
        window.location.assign(json.url);
        return;
      }
      setErreur(json.message ?? "Le paiement ne répond pas. Réessaie dans un instant.");
    } catch {
      setErreur("Pas de connexion. Réessaie dans un instant.");
    }
    setEnvoi(false);
  };
  return (
    <form className={s.bloc} onSubmit={payer}>
      <h2>Recharger ma carte</h2>
      {recharge.test && <p className={s.test}>Mode test : aucun vrai paiement.</p>}
      <div className={s.tuiles} role="radiogroup" aria-label="Pack">
        {recharge.packs.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={choix === p.id}
            className={`${s.tuile} ${choix === p.id ? s.tuileChoisie : ""}`}
            onClick={() => setChoix(p.id)}
          >
            {p.populaire && <small className={s.populaire}>Populaire</small>}
            <b>{p.libelle || photos(p.photos)}</b>
            <span className={s.prixLigne}>
              {euros(p.prixCents)}
              {p.economie > 0 && <><s>{euros(p.creditCents)}</s><em className={s.pastille}>−{p.economie} %</em></>}
            </span>
          </button>
        ))}
      </div>
      <p className={s.note}>1 photo = {euros(recharge.prixPhotoCents)}. Le prix d&apos;une photo peut changer d&apos;un lieu à l&apos;autre ; tu en as souvent plus quand tu en imprimes plusieurs d&apos;un coup.</p>
      <label className={s.champ}>
        <span>E-mail pour le reçu (facultatif)</span>
        <input type="email" autoComplete="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {erreur && <p className={s.erreur}>{erreur}</p>}
      <button className={s.bouton} disabled={!pack || envoi}>{envoi ? "Un instant…" : pack ? `Payer ${euros(pack.prixCents)}` : "Choisis un pack"}</button>
      {pack && (
        <p className={s.note} style={{ marginTop: 10 }}>
          {photos(pack.photos)} sur ta carte{pack.creditCents > pack.prixCents ? ` · tu économises ${euros(pack.creditCents - pack.prixCents)}` : ""}. Ton crédit est sur ta carte dès le paiement.
        </p>
      )}
      <p className={s.note}>En payant, tu demandes que ton crédit soit utilisable tout de suite. Il n&apos;est pas remboursable une fois utilisé.</p>
    </form>
  );
}

function Comment({ carte }: { carte: Carte | null }) {
  const actif = carte?.etat === "active" ? carte : null;
  const lieu = carte ? `« ${carte.lieu} »` : "le lieu où tu l'as reçue";
  const ou =
    actif?.zone === "RESEAU" ? "Dans tous les lieux équipés de photos Selfizee."
    : actif?.zone === "GROUPE" && actif.lieuxGroupe?.length ? `Dans ces lieux : ${actif.lieuxGroupe.join(", ")}.`
    : `Aux appareils Selfizee de ${lieu}.`;
  return (
    <>
      <h1 className={s.titre}>Comment ça marche</h1>
      <div className={s.bloc}>
        <ol className={s.etapes}>
          <li><span><b>Scanne ta carte</b>Le QR code au dos affiche ton crédit et tes passages, quand tu veux.</span></li>
          <li><span><b>Fais tes photos</b>Installe-toi devant l&apos;appareil Selfizee, prends la pose et choisis tes photos à imprimer.</span></li>
          <li><span><b>Paie avec ta carte</b>Au moment de payer, pose ta carte sur le terminal de paiement, comme une carte bancaire.</span></li>
        </ol>
      </div>
      <div className={`${s.bloc} ${s.faq}`}>
        <h2>Questions courantes</h2>
        <details><summary>Où ma carte fonctionne-t-elle ?</summary><p>{ou} Le prix d&apos;une photo peut changer d&apos;un lieu à l&apos;autre.</p></details>
        <details>
          <summary>Combien de temps ma carte est-elle valable ?</summary>
          <p>
            {actif?.validite ? `${actif.validite.charAt(0).toUpperCase()}${actif.validite.slice(1)}.` : actif ? "Sans limite de durée." : "La durée dépend de ta carte."}
            {actif?.valableJusquau ? ` La date exacte est affichée sous ton crédit : ${jour(actif.valableJusquau)}.` : ""}
          </p>
        </details>
        <details><summary>Comment voir ce qu&apos;il me reste ?</summary><p>Scanne à nouveau le QR code de ta carte : ton crédit et tes passages s&apos;affichent.</p></details>
        <details><summary>Je n&apos;ai plus assez de crédit</summary><p>Paie tes photos par carte bancaire sur le terminal, comme d&apos;habitude.</p></details>
        <details><summary>Plusieurs personnes peuvent-elles utiliser la même carte ?</summary><p>Oui : celui qui tient la carte paie. Pratique pour un groupe ou une équipe.</p></details>
        <details><summary>J&apos;ai perdu ma carte</summary><p>Écris-nous depuis la page Assistance : on bloque la carte pour que personne d&apos;autre ne s&apos;en serve.</p></details>
        <details><summary>Puis-je être remboursé ?</summary><p>Non : le crédit chargé sur la carte n&apos;est pas remboursé. Il reste utilisable jusqu&apos;à la fin de validité de la carte.</p></details>
        <details><summary>Ma photo n&apos;est pas sortie</summary><p>Rien n&apos;est retiré de ta carte si la photo ne s&apos;imprime pas. En cas de doute, écris-nous depuis la page Assistance.</p></details>
      </div>
    </>
  );
}

const SOUCIS = [
  { cle: "ne_passe_pas", titre: "Ma carte ne passe pas sur le terminal", reponse: "Pose-la bien à plat sur le terminal, 2 secondes, au moment où l'écran demande le paiement. Vérifie ton crédit en scannant le QR code. Si ça ne passe toujours pas, écris-nous ci-dessous." },
  { cle: "photo", titre: "Ma photo n'est pas sortie", reponse: "Rien n'est retiré de ta carte quand une photo ne s'imprime pas. Regarde « Tes passages » : si un montant a été retiré quand même, écris-nous." },
  { cle: "perdue", titre: "J'ai perdu ma carte", reponse: "Écris-nous ci-dessous avec le numéro de ta carte si tu l'as noté : on la bloque pour que personne d'autre ne s'en serve." },
  { cle: "autre", titre: "Autre chose", reponse: "Écris-nous ci-dessous : on te répond par e-mail." },
] as const;

function Assistance({ jeton, carte }: { jeton: string; carte: Carte | null }) {
  const [sujet, setSujet] = useState<(typeof SOUCIS)[number]["cle"] | null>(null);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [envoi, setEnvoi] = useState<"pret" | "envoi" | "envoye">("pret");
  const [erreur, setErreur] = useState<string | null>(null);
  const dernier = carte?.etat === "active" ? carte.passages.find((p) => p.type === "photos") : undefined;

  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    setEnvoi("envoi");
    setErreur(null);
    try {
      const r = await fetch(`${PUBLIC_URL}/${encodeURIComponent(jeton)}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, message, ...(sujet ? { sujet } : {}) }),
      });
      if (r.ok) return setEnvoi("envoye");
      const json = (await r.json().catch(() => ({}))) as { message?: string };
      setErreur(r.status === 400 ? "Vérifie ton e-mail et écris quelques mots." : (json.message ?? "Le message n'est pas parti. Réessaie."));
    } catch {
      setErreur("Pas de connexion. Réessaie dans un instant.");
    }
    setEnvoi("pret");
  };

  return (
    <>
      <h1 className={s.titre}>Un souci ?</h1>
      <div className={`${s.bloc} ${s.faq}`}>
        <p>Touche ton problème : la réponse est souvent là.</p>
        {SOUCIS.map((x) => (
          <details key={x.cle} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setSujet(x.cle)}>
            <summary>{x.titre}</summary>
            <p>{x.reponse}</p>
          </details>
        ))}
      </div>
      <div className={s.bloc}>
        <h2>Nous écrire</h2>
        {envoi === "envoye" ? (
          <p className={s.envoye}>Message reçu. On te répond par e-mail à {email}.</p>
        ) : (
          <form onSubmit={envoyer}>
            {carte && (
              <p>
                Joints à ton message : carte {carte.numero}
                {dernier ? ` · dernier passage ${quand(dernier.le)}` : ""}
              </p>
            )}
            <label className={s.champ}>
              <span>Ton e-mail, pour te répondre</span>
              <input type="email" required maxLength={200} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className={s.champ}>
              <span>Ton message</span>
              <textarea required minLength={2} maxLength={2000} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            {erreur && <p className={s.erreur}>{erreur}</p>}
            <button className={s.bouton} disabled={envoi === "envoi"}>{envoi === "envoi" ? "Envoi…" : "Envoyer"}</button>
          </form>
        )}
      </div>
      <div className={s.bloc}>
        <p>E-mail : <a className={s.lien} href={`mailto:${CONTACT}`}>{CONTACT}</a></p>
      </div>
    </>
  );
}

function APropos({ onAide }: { onAide: () => void }) {
  return (
    <>
      <h1 className={s.titre}>À propos</h1>
      <div className={s.bloc}>
        <p>Selfizee installe des appareils photo en libre-service dans les lieux de sortie : tu poses, tu repars avec tes photos imprimées.</p>
        <p>La carte photo te permet de payer tes photos sans carte bancaire, pour toi, ton groupe ou ton équipe.</p>
      </div>
      <div className={s.bloc}>
        <h2>Nous contacter</h2>
        <p>E-mail : <a className={s.lien} href={`mailto:${CONTACT}`}>{CONTACT}</a></p>
        <p>Un souci avec ta carte ? <button type="button" className={s.lien} onClick={onAide}>Assistance</button></p>
      </div>
    </>
  );
}

function ViePrivee() {
  return (
    <>
      <h1 className={s.titre}>Vie privée</h1>
      <div className={s.bloc}>
        <p>Ta carte est anonyme : elle marche sans compte, sans nom et sans e-mail.</p>
      </div>
      <div className={s.bloc}>
        <h2>Ce que nous gardons</h2>
        <p><b>Ta carte</b> : son numéro, son crédit, tes passages (date, lieu, nombre de photos).</p>
        <p><b>Ton e-mail</b> : seulement si tu nous écris, pour te répondre.</p>
      </div>
      <div className={s.bloc}>
        <h2>Ce que nous ne faisons pas</h2>
        <p>Pas de publicité, pas de revente de tes données, pas d&apos;e-mail sans ton accord.</p>
      </div>
      <div className={s.bloc}>
        <h2>Tes droits</h2>
        <p>
          Tu peux demander à voir, corriger ou supprimer tes données : <a className={s.lien} href={`mailto:${CONTACT}`}>{CONTACT}</a>, avec le numéro de ta carte. Tu peux aussi saisir la CNIL.
        </p>
        <p>Tes photos ont leur propre page d&apos;information, sur la page où tu les retrouves.</p>
      </div>
    </>
  );
}
