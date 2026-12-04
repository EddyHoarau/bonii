import { aujourdhuiParis } from "@/lib/echeances";
import { alertesEcheances } from "@/lib/notifications";
import { envoyerAlerte } from "@/lib/push";
import { clientAdmin } from "@/lib/supabase/admin";
import { ECHEANCES } from "@/lib/vehicules";

type Ligne = Parameters<typeof alertesEcheances>[0][number] & { entreprise_id: string };

/** Chaque matin (vercel.json) : les dirigeants sont prévenus des échéances de leurs véhicules.
 *  Vercel présente CRON_SECRET, une clé que lui seul connaît ; sans elle, rien ne part. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) return new Response("Accès refusé", { status: 401 });

  const aujourdhui = aujourdhuiParis(), admin = clientAdmin();
  // shortcut: tous les véhicules et dirigeants en une fois, à découper par entreprise au-delà de quelques milliers de véhicules.
  const [{ data: vehicules, error }, { data: dirigeants }] = await Promise.all([
    admin.from("vehicules").select(["entreprise_id", "nom", "km", "vidange_km", ...ECHEANCES.map((e) => e[0])].join(", ")).returns<Ligne[]>(),
    admin.from("membres").select("entreprise_id, user_id").eq("role", "dirigeant").returns<{ entreprise_id: string; user_id: string }[]>(),
  ]);
  if (error) return new Response("Lecture impossible", { status: 500 });

  const parEntreprise = Map.groupBy(vehicules ?? [], (v) => v.entreprise_id);
  let alertes = 0, telephones = 0;
  for (const [entrepriseId, liste] of parEntreprise) {
    const lignes = alertesEcheances(liste, aujourdhui);
    const destinataires = (dirigeants ?? []).filter((d) => d.entreprise_id === entrepriseId).map((d) => d.user_id);
    if (!lignes.length || !destinataires.length) continue;
    alertes++;
    telephones += await envoyerAlerte(entrepriseId, destinataires, {
      titre: lignes.length > 1 ? "Échéances de vos véhicules" : "Échéance d'un véhicule",
      texte: lignes.join(" "),
      lien: "/vehicules",
    });
  }
  return Response.json({ jour: aujourdhui, entreprises: alertes, telephones });
}
