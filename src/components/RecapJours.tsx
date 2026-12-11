"use client";

import type { RecapJour } from "@/lib/api";
import { euros, jour, nombre, pct } from "@/lib/format";
import { aujourdhui, ymd } from "@/components/FiltresPage";
import { Vide } from "@/components/Etat";

const jourSemaine = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });

/** « hier », « avant-hier »… pour les jours proches */
function proche(cle: string, auj: string): string | null {
  const ecart = Math.round((new Date(auj).getTime() - new Date(cle).getTime()) / 86_400_000);
  return ecart === 0 ? "aujourd'hui" : ecart === 1 ? "hier" : ecart === 2 ? "avant-hier" : null;
}

/**
 * Récap jour par jour de la période (retour de Sébastien du 11/12) : encaissé, ventes, impressions, photos prises,
 * conversion. Du plus récent au plus ancien ; l'API ne renvoie que les jours d'ouverture (ou avec de l'activité).
 */
export function RecapJours({ jours, ht, unLieu }: { jours: RecapJour[]; ht: boolean; unLieu?: boolean }) {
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

  return (
    <div>
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface text-left text-xs text-ink-2">
            <tr>
              <th className="py-2 pr-3 font-medium">Jour</th>
              <th className="py-2 pr-3 text-right font-medium">Encaissé {ht ? "HT" : "TTC"}</th>
              <th className="py-2 pr-3 text-right font-medium">Ventes</th>
              <th className="py-2 pr-3 text-right font-medium">Impressions</th>
              <th className="py-2 pr-3 text-right font-medium">Photos prises</th>
              <th className="py-2 pr-3 text-right font-medium">Photos achetées</th>
              <th className="py-2 text-right font-medium">Conversion</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {jours.map((j) => {
              const pres = proche(j.jour, auj);
              return (
                <tr key={j.jour} className="border-t border-line">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className="text-ink-2">{jourSemaine.format(new Date(j.jour))}</span> {jour(j.jour)}
                    {pres && <span className="ml-1.5 text-xs text-ink-muted">{pres}</span>}
                    {!j.ouvert && <span className="ml-1.5 text-xs text-ink-muted">(jour de fermeture)</span>}
                  </td>
                  <td className="py-2 pr-3 text-right font-medium">
                    {euros(montant(j))}
                    {j.nbPrivatisations > 0 && <div className="text-xs font-normal text-ink-muted">dont privatisation</div>}
                  </td>
                  <td className="py-2 pr-3 text-right text-ink-2">{nombre(j.nbVentes)}</td>
                  <td className="py-2 pr-3 text-right">{nombre(j.impressionsPayantes)}</td>
                  <td className="py-2 pr-3 text-right">{nombre(j.photosPrises)}</td>
                  <td className="py-2 pr-3 text-right text-ink-2">{nombre(j.photosAchetees)}</td>
                  <td className="py-2 text-right">{j.photosPrises ? pct(j.tauxConversion) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="tabular">
            <tr className="border-t-2 border-line font-medium">
              <td className="py-2 pr-3">
                Total <span className="text-xs font-normal text-ink-muted">({nombre(jours.length)} jour{jours.length > 1 ? "s" : ""})</span>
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
