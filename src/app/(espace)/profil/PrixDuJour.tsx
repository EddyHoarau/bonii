import { aujourdhuiParis } from "@/lib/echeances";
import { cadre, distanceKm, prixLitre, prixMedian } from "@/lib/carburant";
import { prixGazole } from "@/lib/services";
import type { clientSupabase } from "@/lib/supabase/serveur";
import { UtiliserPrix } from "./UtiliserPrix";

/** Prix du gazole du jour autour du départ de la dernière tournée, à reporter dans « Gazole hors taxe ». */
export async function PrixDuJour({ supabase }: { supabase: Awaited<ReturnType<typeof clientSupabase>> }) {
  // RLS : seules les tournées de l'entreprise du dirigeant reviennent.
  const { data: t } = await supabase.from("tournees").select("depart, depart_lat, depart_lon").not("depart_lat", "is", null)
    .order("jour", { ascending: false }).limit(1).maybeSingle<{ depart: string; depart_lat: number; depart_lon: number }>();
  if (!t) return null;
  const depot = { lat: t.depart_lat, lon: t.depart_lon }, stations = await prixGazole(cadre([depot], 5));
  // Le rectangle de recherche déborde dans ses coins : on ne garde que le cercle de 5 km.
  const prix = stations && prixMedian(stations.filter((s) => distanceKm(depot, s) <= 5), aujourdhuiParis());
  if (!prix) return null;
  return (
    <div className="prix-du-jour">
      <p>
        Gazole aujourd&apos;hui autour de {t.depart} : <strong>{prixLitre(prix.ttc)} TTC</strong> le litre, soit{" "}
        <strong>{prix.ht.toFixed(2).replace(".", ",")} € hors taxe</strong> (prix médian de {prix.nb} station{prix.nb > 1 ? "s" : ""} à moins de 5 km).
      </p>
      <p className="sub">
        Hors taxe : la TVA de 20 % est récupérable en entier sur le gazole d&apos;un utilitaire (80 % pour une voiture de tourisme).
        Source : prix-carburants.gouv.fr.
      </p>
      <UtiliserPrix ht={prix.ht} />
    </div>
  );
}
