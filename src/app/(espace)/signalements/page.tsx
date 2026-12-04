import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EntetePage } from "@/components/EntetePage";
import { aujourdhuiParis } from "@/lib/echeances";
import { trierSignalements } from "@/lib/signalements";
import { membreConnecte } from "@/lib/supabase/serveur";
import { FormulaireSignalement } from "./FormulaireSignalement";
import { COLONNES_SIGNALEMENT, ListeSignalements, liensPhotos, type LigneSignalement } from "./ListeSignalements";

export const metadata = { title: "Signalements · Bonii" };

export default function PageSignalements() {
  return (
    <div className="app">
      <Suspense><Contenu /></Suspense>
    </div>
  );
}

type Vehicule = { id: string; nom: string; immatriculation: string | null };

async function Contenu() {
  const { supabase, userId, entrepriseId, role } = await membreConnecte();
  if (!userId) redirect("/connexion");
  if (!entrepriseId) redirect("/");
  const dirigeant = role === "dirigeant";

  // RLS : le chauffeur ne reçoit que ses signalements, le dirigeant ceux de toute l'entreprise.
  // vehicules_equipe() : nom et immatriculation, sans les coûts (migration 0016).
  const [{ data: v }, { data: s }, { data: membres }, { data: tournee }] = await Promise.all([
    supabase.rpc("vehicules_equipe"),
    supabase.from("signalements").select(COLONNES_SIGNALEMENT).order("cree_le", { ascending: false }).limit(dirigeant ? 200 : 50).returns<LigneSignalement[]>(),
    dirigeant ? supabase.from("membres").select("user_id, nom").returns<{ user_id: string; nom: string | null }[]>() : Promise.resolve({ data: [] }),
    supabase.from("tournees").select("vehicule_id").eq("chauffeur_id", userId).eq("jour", aujourdhuiParis()).not("vehicule_id", "is", null)
      .limit(1).maybeSingle<{ vehicule_id: string }>(),
  ]);
  const vehicules = (v ?? []) as Vehicule[], lignes = trierSignalements(s ?? []);
  const liens = await liensPhotos(supabase, lignes);
  const noms = new Map((membres ?? []).map((m) => [m.user_id, m.nom ?? "Chauffeur"]));
  const nomsVehicules = new Map(vehicules.map((x) => [x.id, x.nom]));
  const formulaire = <FormulaireSignalement vehicules={vehicules} vehiculeDuJour={tournee?.vehicule_id ?? null} />;
  const aTraiter = lignes.filter((x) => x.a_traiter && x.statut !== "regle").length;

  return (
    <>
      <EntetePage
        titre={dirigeant ? "Signalements" : "Signaler"}
        sous={dirigeant
          ? "Pannes, dommages et contrôles visuels des chauffeurs. Les plus urgents sont en haut."
          : "Un problème sur le véhicule, ou le contrôle visuel avant de partir. Votre dirigeant le voit tout de suite dans Bonii."}
      />
      {!dirigeant && <section className="panel pad">{formulaire}</section>}

      <section className="panel pad">
        <h2>{dirigeant ? "À traiter" : "Mes signalements"}</h2>
        <p className="sub">{aTraiter === 0 ? "Rien en attente." : aTraiter + (aTraiter > 1 ? " signalements en attente." : " signalement en attente.")}</p>
        {lignes.length === 0
          ? <p className="note vide">Aucun signalement pour l&apos;instant.</p>
          : <ListeSignalements lignes={lignes} vehicules={nomsVehicules} noms={noms} liens={liens} dirigeant={dirigeant} userId={userId} />}
      </section>

      {dirigeant && (
        <section className="panel pad">
          <details className="reglages">
            <summary>Signaler moi-même</summary>
            <p className="sub">Si vous conduisez : même formulaire que vos chauffeurs.</p>
            {formulaire}
          </details>
        </section>
      )}
    </>
  );
}
