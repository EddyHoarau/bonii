import type { clientSupabase } from "@/lib/supabase/serveur";
import { ActualisationAuto } from "./ActualisationAuto";
import { Suspense } from "react";
import { EntetePage } from "./EntetePage";
import { FairePlein } from "./FairePlein";
import { GuidageTournee } from "./GuidageTournee";
import { aujourdhuiParis, dateFr } from "@/lib/echeances";
import { lienGuidage } from "@/lib/equipe";
import { IconeGuidage } from "@/lib/icones";
import { bilanLivraisons, etatLivraison, heureLivraison } from "@/lib/tournees";
import { BoutonsLivraison } from "./BoutonsLivraison";

type Tournee = { id: string; nom: string; jour: string; depart: string; depart_lat: number | null; depart_lon: number | null; heure_depart: string; optimisee_le: string | null; fin: string | null; vehicule_id: string | null };
type Arret = { id: string; tournee_id: string; adresse: string; lat: number | null; lon: number | null; arrivee: string | null; colis: number; avant: string | null; livre_le: string | null; absent_le: string | null };

/** Ce que voit un chauffeur : ses tournées d'aujourd'hui et à venir, arrêt par arrêt. Rien d'autre (règles RLS de la migration 0007). */
export async function EspaceChauffeur({ supabase, userId }: { supabase: Awaited<ReturnType<typeof clientSupabase>>; userId: string }) {
  const aujourdhui = aujourdhuiParis();
  const { data: t } = await supabase.from("tournees").select("id, nom, jour, depart, depart_lat, depart_lon, heure_depart, optimisee_le, fin, vehicule_id")
    .eq("chauffeur_id", userId).gte("jour", aujourdhui).order("jour").order("heure_depart").returns<Tournee[]>();
  const tournees = t ?? [];
  const { data: a } = tournees.length
    ? await supabase.from("arrets").select("id, tournee_id, adresse, lat, lon, arrivee, colis, avant, livre_le, absent_le").in("tournee_id", tournees.map((x) => x.id)).order("ordre").returns<Arret[]>()
    : { data: [] as Arret[] };
  const arrets = a ?? [];
  // Nom du véhicule de chaque tournée, sans les coûts (migration 0016).
  const { data: v } = tournees.some((x) => x.vehicule_id)
    ? await supabase.rpc("vehicules_equipe")
    : { data: [] };
  const vehicules = new Map(((v ?? []) as { id: string; nom: string }[]).map((x) => [x.id, x.nom]));

  return (
    <>
      {/* Les changements du dirigeant (arrêt ajouté, nouvel ordre) apparaissent sans recharger. */}
      <ActualisationAuto />
      {/* Notes de frais et messages sont dans le menu (en bas sur téléphone). */}
      <EntetePage titre="Ma tournée" sous="Vos arrêts, dans l'ordre de passage. « Y aller » ouvre le guidage." />
      {tournees.length === 0 && <section className="panel pad"><p className="note vide">Aucune tournée ne vous est confiée pour aujourd&apos;hui ni pour les jours à venir.</p></section>}
      {tournees.map((x) => {
        const stops = arrets.filter((s) => s.tournee_id === x.id), bilan = bilanLivraisons(stops);
        return (
          <section className="panel pad" key={x.id}>
            <h2>{x.nom}</h2>
            <p className="sub">{x.jour === aujourdhui ? "Aujourd'hui" : dateFr(x.jour)}, départ à {x.heure_depart.slice(0, 5)} de {x.depart}{x.vehicule_id && vehicules.get(x.vehicule_id) ? ", avec " + vehicules.get(x.vehicule_id) : ""}. {stops.length} {stops.length > 1 ? "arrêts" : "arrêt"}, {stops.reduce((n, s) => n + s.colis, 0)} colis{x.optimisee_le ? (x.fin ? ", fin vers " + x.fin.slice(0, 5) + "." : ".") : ", ordre de passage pas encore calculé."}</p>
            {bilan && <p className="note" role="status">{bilan}.</p>}
            {/* Google Maps ne reçoit que les arrêts qui restent à livrer ; les numéros restent ceux de la liste. */}
            <GuidageTournee arrets={stops.map((s) => (etatLivraison(s) !== "a_livrer" ? { lat: null, lon: null } : s))} />
            <ol className="liste arrets">
              {stops.map((s, i) => { const etat = etatLivraison(s); return (
                <li key={s.id} className={"ligne etat-ok " + etat}>
                  <div className="ident arret"><span className="numero" aria-hidden="true">{i + 1}</span><span className="ident">
                      <span className="nom"><span className="sr">Arrêt {i + 1} : </span>{s.adresse}</span>
                      <span className="pastilles"><span className="etiquette">{s.colis} colis</span>{s.avant && <span className="etiquette">Avant {s.avant.slice(0, 5)}</span>}</span>
                    </span></div>
                  <span className="echeance">{heureLivraison(s) ?? (s.arrivee ? "Vers " + s.arrivee.slice(0, 5) : "")}</span>
                  <div className="actions">
                    {etat === "a_livrer" && (s.lat !== null && s.lon !== null
                      ? <a className="bouton" href={lienGuidage(s.lat, s.lon)} target="_blank" rel="noreferrer"><IconeGuidage />Y aller</a>
                      : <span className="meta">Position inconnue</span>)}
                    <BoutonsLivraison arretId={s.id} etat={etat} numero={i + 1} />
                  </div>
                </li>
              ); })}
            </ol>
            <details className="reglages">
              <summary>Faire le plein</summary>
              <p className="sub">Les stations les moins chères à moins de 2 km du départ ou d&apos;un arrêt.</p>
              <Suspense fallback={<p className="note">Recherche des prix…</p>}>
                <FairePlein points={[{ lat: x.depart_lat, lon: x.depart_lon }, ...stops]} />
              </Suspense>
            </details>
          </section>
        );
      })}
    </>
  );
}
