"use client";

import type { Granularite, RecapJour } from "@/lib/api";
import { euros, jour, nombre, pct } from "@/lib/format";
import { aujourdhui, ymd } from "@/components/FiltresPage";
import { Vide } from "@/components/Etat";

const jourSemaine = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });

/** « hier », « avant-hier »… pour les jours proches */
function proche(cle: string, auj: string): string | null {
  const ecart = Math.round((new Date(auj).getTime() - new Date(cle).getTime()) / 86_400_000);
  return ecart === 0 ? "aujourd'hui" : ecart === 1 ? "hier" : ecart === 2 ? "avant-hier" : null;
}

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const moisAnnee = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

/** Une ligne du récap : un jour, ou une semaine / un mois qui additionne ses jours */
interface Ligne {
  cle: string;
  jour: RecapJour | null;
  nbJours: number;
  caTotalTtcCents: number;
  caTotalHtCents: number;
  nbPrivatisations: number;
  nbVentes: number;
  impressionsPayantes: number;
  photosPrises: number;
  photosAchetees: number;
}

/** Début de la semaine (lundi, comme le graphique) ou du mois d'un jour « AAAA-MM-JJ » */
function debutGroupe(cle: string, g: Granularite): string {
  if (g === "annee") return `${cle.slice(0, 4)}-01-01`;
  if (g === "mois") return `${cle.slice(0, 7)}-01`;
  if (g === "semaine") {
    const d = new Date(cle);
    return ymd(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000));
  }
  return cle;
}

/** Jours regroupés par semaine ou par mois (retour du 23/12 : le regroupement choisi vaut aussi pour le tableau) */
function regrouper(jours: RecapJour[], g: Granularite): Ligne[] {
  const lignes = new Map<string, Ligne>();
  for (const j of jours) {
    const cle = debutGroupe(j.jour, g);
    const l = lignes.get(cle) ?? { cle, jour: null, nbJours: 0, caTotalTtcCents: 0, caTotalHtCents: 0, nbPrivatisations: 0, nbVentes: 0, impressionsPayantes: 0, photosPrises: 0, photosAchetees: 0 };
    l.jour = g === "jour" ? j : null;
    l.nbJours++;
    l.caTotalTtcCents += j.caTotalTtcCents;
    l.caTotalHtCents += j.caTotalHtCents;
    l.nbPrivatisations += j.nbPrivatisations;
    l.nbVentes += j.nbVentes;
    l.impressionsPayantes += j.impressionsPayantes;
    l.photosPrises += j.photosPrises;
    l.photosAchetees += j.photosAchetees;
    lignes.set(cle, l);
  }
  // Les jours arrivent du plus récent au plus ancien : les groupes aussi
  return [...lignes.values()];
}

const UNITES: Record<Granularite, [string, string]> = { jour: ["Jour", "jour"], semaine: ["Semaine", "semaine"], mois: ["Mois", "mois"], annee: ["Année", "année"] };

/**
 * Récap jour par jour de la période (retour de Sébastien du 11/12) : encaissé, ventes, impressions, photos prises,
 * conversion. Du plus récent au plus ancien ; l'API ne renvoie que les jours d'ouverture (ou avec de l'activité).
 */
export function RecapJours({ jours, ht, unLieu, granularite = "jour" }: { jours: RecapJour[]; ht: boolean; unLieu?: boolean; granularite?: Granularite }) {
  if (!jours.length) return <Vide>{unLieu ? "Aucun jour d'ouverture sur la période." : "Aucune activité sur la période."}</Vide>;
  const auj = ymd(aujourdhui());
  const montant = (j: { caTotalTtcCents: number; caTotalHtCents: number }) => (ht ? j.caTotalHtCents : j.caTotalTtcCents);
  const total = jours.reduce(
    (t, j) => ({
      caTotalTtcCents: t.caTotalTtcCents + j.caTotalTtcCents,
      caTotalHtCents: t.caTotalHtCents + j.caTotalHtCents,
      nbVentes: t.nbVentes + j.nbVentes,
      impressionsPayantes: t.impressionsPayantes + j.impressionsPayantes,
      photosPrises: t.photosPrises + j.photosPrises,
      photosAchetees: t.photosAchetees + j.photosAchetees,
    }),
    { caTotalTtcCents: 0, caTotalHtCents: 0, nbVentes: 0, impressionsPayantes: 0, photosPrises: 0, photosAchetees: 0 }
  );
  const parPaiement = jours.some((j) => j.sourcePhotosPrises === "paiement" && j.photosPrises > 0);
  const lignes = regrouper(jours, granularite);
  const [titreColonne, unite] = UNITES[granularite];
  const jourLibelle = unLieu ? "jour d'ouverture" : "jour d'activité";

  return (
    <div>
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface text-left text-xs text-ink-2">
            <tr>
              <th className="py-2 pr-3 font-medium">{titreColonne}</th>
              <th className="py-2 pr-3 text-right font-medium">Encaissé {ht ? "HT" : "TTC"}</th>
              <th className="py-2 pr-3 text-right font-medium">Ventes</th>
              <th className="py-2 pr-3 text-right font-medium">Impressions</th>
              <th className="py-2 pr-3 text-right font-medium">Photos prises</th>
              <th className="py-2 pr-3 text-right font-medium">Photos achetées</th>
              <th className="py-2 text-right font-medium">Conversion</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {lignes.map((j) => {
              const pres = j.jour && proche(j.jour.jour, auj);
              const finSemaine = ymd(new Date(new Date(j.cle).getTime() + 6 * 86_400_000));
              const enCours = granularite === "semaine" ? j.cle <= auj && auj <= finSemaine : auj.startsWith(j.cle.slice(0, granularite === "mois" ? 7 : 4));
              return (
                <tr key={j.cle} className="border-t border-line">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {j.jour ? (
                      <>
                        <span className="text-ink-2">{jourSemaine.format(new Date(j.cle))}</span> {jour(j.cle)}
                        {pres && <span className="ml-1.5 text-xs text-ink-muted">{pres}</span>}
                        {!j.jour.ouvert && <span className="ml-1.5 text-xs text-ink-muted">(jour de fermeture)</span>}
                      </>
                    ) : (
                      <>
                        {granularite === "semaine" ? `du ${dateCourte.format(new Date(j.cle))} au ${jour(finSemaine)}` : granularite === "mois" ? moisAnnee.format(new Date(j.cle)) : j.cle.slice(0, 4)}
                        {enCours && <span className="ml-1.5 text-xs text-ink-muted">{{ semaine: "cette semaine", mois: "ce mois-ci", annee: "cette année" }[granularite as "semaine"]}</span>}
                        <span className="block text-xs text-ink-muted">
                          {nombre(j.nbJours)} {jourLibelle}{j.nbJours > 1 ? "s" : ""}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right font-medium">
                    {euros(montant(j))}
                    {j.nbPrivatisations > 0 && <div className="text-xs font-normal text-ink-muted">dont privatisation</div>}
                  </td>
                  <td className="py-2 pr-3 text-right text-ink-2">{nombre(j.nbVentes)}</td>
                  <td className="py-2 pr-3 text-right">{nombre(j.impressionsPayantes)}</td>
                  <td className="py-2 pr-3 text-right">{nombre(j.photosPrises)}</td>
                  <td className="py-2 pr-3 text-right text-ink-2">{nombre(j.photosAchetees)}</td>
                  <td className="py-2 text-right">{j.photosPrises ? pct(j.photosAchetees / j.photosPrises) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="tabular">
            <tr className="border-t-2 border-line font-medium">
              <td className="py-2 pr-3">
                Total{" "}
                <span className="text-xs font-normal text-ink-muted">
                  ({granularite !== "jour" && `${nombre(lignes.length)} ${unite}${lignes.length > 1 && unite !== "mois" ? "s" : ""}, `}
                  {nombre(jours.length)} jour{jours.length > 1 ? "s" : ""})
                </span>
              </td>
              <td className="py-2 pr-3 text-right">{euros(montant(total))}</td>
              <td className="py-2 pr-3 text-right">{nombre(total.nbVentes)}</td>
              <td className="py-2 pr-3 text-right">{nombre(total.impressionsPayantes)}</td>
              <td className="py-2 pr-3 text-right">{nombre(total.photosPrises)}</td>
              <td className="py-2 pr-3 text-right">{nombre(total.photosAchetees)}</td>
              <td className="py-2 text-right">{total.photosPrises ? pct(total.photosAchetees / total.photosPrises) : "—"}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {parPaiement && (
        <p className="mt-2 text-xs text-ink-muted">
          Sans parcours des invités, « photos prises » compte les séances arrivées au paiement.
        </p>
      )}
    </div>
  );
}
