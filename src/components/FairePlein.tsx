import { aujourdhuiParis, dateFr, jourParis } from "@/lib/echeances";
import { cadre, prixLitre, RAYON_KM, stationsProches } from "@/lib/carburant";
import { lienGuidage } from "@/lib/equipe";
import { nf1 } from "@/lib/format";
import { IconeGuidage } from "@/lib/icones";
import { prixGazole } from "@/lib/services";

type Point = { lat: number | null; lon: number | null };

/** Les stations les moins chères autour du départ et des arrêts d'une tournée (gazole, prix publics). */
export async function FairePlein({ points }: { points: Point[] }) {
  const connus = points.filter((p): p is { lat: number; lon: number } => p.lat !== null && p.lon !== null);
  if (!connus.length) return <p className="note vide">Les positions des arrêts ne sont pas encore connues.</p>;
  const stations = await prixGazole(cadre(connus));
  if (!stations) return <p className="note">Prix indisponibles pour l&apos;instant (service public injoignable). Réessayez plus tard.</p>;
  const aujourdhui = aujourdhuiParis(), proches = stationsProches(stations, connus, aujourdhui);
  if (!proches.length) return <p className="note vide">Aucune station avec un prix récent à moins de {RAYON_KM} km du départ ou d&apos;un arrêt.</p>;
  return (
    <>
      <ul className="liste">
        {proches.map((s) => {
          const jour = jourParis(s.maj);
          return (
            <li key={s.id} className="ligne">
              <div className="ident">
                <span className="nom">{s.ville}, {s.adresse}</span>
                <span className="meta">{["à " + nf1(s.km) + " km d'un arrêt ou du départ", jour === aujourdhui ? "prix du jour" : "prix du " + dateFr(jour), s.auto && "automate 24 h/24"].filter(Boolean).join(", ")}</span>
              </div>
              <span className="echeance">{prixLitre(s.prix)} le litre</span>
              <div className="actions"><a className="bouton" href={lienGuidage(s.lat, s.lon)} target="_blank" rel="noreferrer"><IconeGuidage />Y aller</a></div>
            </li>
          );
        })}
      </ul>
      <p className="sub">Gazole, prix TTC. Source : prix-carburants.gouv.fr (ministère de l&apos;Économie), mis à jour par les stations.</p>
    </>
  );
}
