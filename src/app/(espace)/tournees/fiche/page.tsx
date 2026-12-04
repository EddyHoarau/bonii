import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BoutonSupprimer } from "@/components/BoutonSupprimer";
import { clientSupabase } from "@/lib/supabase/serveur";
import { dateFr } from "@/lib/echeances";
import { bilanLivraisons, dureeFr, enRetard, etatLivraison, heureLivraison, type ModeArrivee } from "@/lib/tournees";
import { nf1 } from "@/lib/format";
import { IconeAjouter, IconeDescendre, IconeFait, IconeGuidage, IconeHorloge, IconeMoins, IconeMonter, IconeSupprimer } from "@/lib/icones";
import { lienGuidage } from "@/lib/equipe";
import { changerAvant, changerColis, corrigerArret, deplacerArret, supprimerArret, supprimerTournee, validerArret } from "../actions";
import { AjoutAdresses } from "./AjoutAdresses";
import { BoutonOptimiser } from "./BoutonOptimiser";
import { ChoixChauffeur } from "./ChoixChauffeur";
import { ChoixVehicule } from "./ChoixVehicule";
import { BoutonsLivraison } from "@/components/BoutonsLivraison";
import { ActualisationAuto } from "@/components/ActualisationAuto";
import { EntetePage } from "@/components/EntetePage";
import { FairePlein } from "@/components/FairePlein";
import { GuidageTournee } from "@/components/GuidageTournee";

export const metadata = { title: "Tournée · Bonii" };
// La lecture des photos et le calcul de l'ordre de passage peuvent prendre plusieurs dizaines de secondes.
export const maxDuration = 60;

export default function PageFicheTournee({ searchParams }: PageProps<"/tournees/fiche">) {
  return (
    <div className="app">
      <Suspense><Fiche searchParams={searchParams} /></Suspense>
    </div>
  );
}

type Tournee = {
  nom: string; jour: string; depart: string; depart_lat: number | null; depart_lon: number | null; heure_depart: string; minutes_par_colis: number; optimisee_le: string | null;
  km: number | null; duree_minutes: number | null; fin: string | null; chauffeur_id: string | null; vehicule_id: string | null; arrivee_mode: ModeArrivee; arrivee: string | null;
};
type Arret = { id: string; adresse: string; reconnue: string | null; lat: number | null; lon: number | null; fiable: boolean; arrivee: string | null; colis: number; avant: string | null; livre_le: string | null; absent_le: string | null };

const FIN: Record<ModeArrivee, (t: Tournee) => string> = {
  depart: () => "retour au départ",
  adresse: (t) => "arrivée " + t.arrivee,
  dernier: () => "fin au dernier arrêt",
};

async function Fiche({ searchParams }: { searchParams: PageProps<"/tournees/fiche">["searchParams"] }) {
  const { id } = await searchParams;
  const supabase = await clientSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/connexion");

  // RLS : une tournée d'une autre entreprise ne revient pas, comme si elle n'existait pas.
  const valide = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
  const { data: tournee } = valide
    ? await supabase.from("tournees").select("nom, jour, depart, depart_lat, depart_lon, heure_depart, minutes_par_colis, optimisee_le, km, duree_minutes, fin, chauffeur_id, vehicule_id, arrivee_mode, arrivee").eq("id", id).maybeSingle<Tournee>()
    : { data: null };
  if (!valide || !tournee) {
    return <section className="panel pad"><h2>Tournée introuvable</h2><p className="note">Elle a peut-être été effacée, comme toutes les tournées de plus de 7 jours. <Link className="lien" href="/tournees">Retour à mes tournées</Link></p></section>;
  }
  const [{ data }, { data: equipe }, { data: parc }] = await Promise.all([
    supabase.from("arrets").select("id, adresse, reconnue, lat, lon, fiable, arrivee, colis, avant, livre_le, absent_le").eq("tournee_id", id).order("ordre").order("cree_le").returns<Arret[]>(),
    supabase.from("membres").select("user_id, nom").eq("role", "chauffeur").order("nom").returns<{ user_id: string; nom: string | null }[]>(),
    supabase.from("vehicules").select("id, nom").order("nom").returns<{ id: string; nom: string }[]>(),
  ]);
  const arrets = data ?? [], chauffeurs = equipe ?? [];
  const aVerifier = arrets.filter((a) => a.lat === null || !a.fiable).length;
  const colis = arrets.reduce((n, a) => n + a.colis, 0), retards = arrets.filter((a) => enRetard(a.arrivee, a.avant)).length;
  const resume = [
    arrets.length + (arrets.length > 1 ? " arrêts" : " arrêt"), colis + " colis",
    tournee.km !== null && nf1(tournee.km) + " km", tournee.duree_minutes !== null && dureeFr(tournee.duree_minutes),
    tournee.fin && "fin vers " + tournee.fin.slice(0, 5),
    bilanLivraisons(arrets),
  ].filter(Boolean).join(", ");

  return (
    <>
      {/* Les livraisons du chauffeur apparaissent sans recharger la page. */}
      <ActualisationAuto />
      <EntetePage titre={tournee.nom} sous={<>{dateFr(tournee.jour)}, départ à {tournee.heure_depart.slice(0, 5)} de {tournee.depart}, {FIN[tournee.arrivee_mode](tournee)}. {nf1(tournee.minutes_par_colis)} min par colis.</>} />
      <section className="panel pad">
        <h2>Chauffeur et arrêts</h2>
        {chauffeurs.length > 0 && <ChoixChauffeur tourneeId={id} chauffeurId={tournee.chauffeur_id} chauffeurs={chauffeurs} />}
        {(parc ?? []).length > 0 && <ChoixVehicule tourneeId={id} vehiculeId={tournee.vehicule_id} vehicules={parc ?? []} />}
        {arrets.length === 0 ? (
          <p className="note vide">Aucune adresse pour l&apos;instant. Ajoutez-les ci-dessous.</p>
        ) : (
          <>
            <p className="note">
              {resume}{tournee.optimisee_le ? "." : ". Heures de passage à calculer."}
              {aVerifier > 0 && " " + aVerifier + (aVerifier > 1 ? " adresses à vérifier." : " adresse à vérifier.")}
              {retards > 0 && " " + retards + (retards > 1 ? " livraisons arrivent après l'heure demandée." : " livraison arrive après l'heure demandée.")}
            </p>
            <GuidageTournee arrets={arrets.map((a) => (etatLivraison(a) !== "a_livrer" ? { lat: null, lon: null } : a))} />
            <ol className="liste arrets">
              {arrets.map((a, i) => {
                const etat = a.lat === null ? "bad" : a.fiable ? "ok" : "warn", retard = enRetard(a.arrivee, a.avant), n = i + 1, livraison = etatLivraison(a), fait = livraison !== "a_livrer";
                return (
                  <li key={a.id} className={"ligne etat-" + etat + " " + livraison}>
                    <div className="ident">
                      <span className="nom">{n}. {a.adresse}</span>
                      <span className="meta">{a.lat === null ? "Adresse introuvable : elle ne sera pas dans l'ordre de passage." : a.fiable ? a.reconnue : "À vérifier, comprise comme : " + a.reconnue}</span>
                      <span className="pastilles">
                        <span className="etiquette">{a.colis} colis</span>
                        {a.avant && <span className={"etiquette" + (retard ? " retard" : "")}>Avant {a.avant.slice(0, 5)}</span>}
                      </span>
                      <details className="reglages">
                        <summary>Colis et horaire</summary>
                        <form action={changerColis} className="actions">
                          <input type="hidden" name="id" value={a.id} />
                          <span className="meta">Colis :</span>
                          <button type="submit" name="pas" value="-1" className="discret" disabled={a.colis <= 1} aria-label={"Un colis de moins, arrêt " + n}><IconeMoins /></button>
                          <b aria-live="polite">{a.colis}</b>
                          <button type="submit" name="pas" value="1" className="discret" aria-label={"Un colis de plus, arrêt " + n}><IconeAjouter /></button>
                        </form>
                        <form action={changerAvant} className="actions">
                          <input type="hidden" name="id" value={a.id} />
                          <label className="meta" htmlFor={"avant-" + a.id}>Livrer avant :</label>
                          <div className="box"><input id={"avant-" + a.id} name="avant" type="time" defaultValue={a.avant?.slice(0, 5) ?? ""} /></div>
                          <button type="submit" className="discret"><IconeHorloge />Enregistrer</button>
                          <button type="submit" name="rapide" value="midi" className="discret">Avant midi</button>
                          {a.avant && <button type="submit" name="rapide" value="aucun" className="discret">Sans horaire</button>}
                        </form>
                      </details>
                      {etat !== "ok" && (
                        <form action={corrigerArret} className="correction">
                          <input type="hidden" name="id" value={a.id} />
                          <div className="box"><input name="adresse" required maxLength={300} defaultValue={a.adresse} aria-label={"Corriger l'adresse " + (i + 1)} /></div>
                          <button type="submit" className="discret">Corriger</button>
                          {etat === "warn" && (
                            <button type="submit" formAction={validerArret} formNoValidate className="discret" aria-label={"C'est la bonne adresse, arrêt " + n}><IconeFait />C&apos;est la bonne</button>
                          )}
                        </form>
                      )}
                    </div>
                    <span className={"echeance" + (retard && !fait ? " etat-warn" : "")}>{heureLivraison(a) ?? (a.arrivee ? "Vers " + a.arrivee.slice(0, 5) + (retard ? ", en retard" : "") : "")}</span>
                    <div className="actions">
                      {/* Le dirigeant conduit souvent lui-même : même guidage que dans l'espace chauffeur. */}
                      {!fait && a.lat !== null && a.lon !== null && (
                        <a className="bouton" href={lienGuidage(a.lat, a.lon)} target="_blank" rel="noreferrer" aria-label={"Y aller : arrêt " + n}><IconeGuidage />Y aller</a>
                      )}
                      <BoutonsLivraison arretId={a.id} etat={livraison} numero={n} />
                      <form action={deplacerArret} className="ordre">
                        <input type="hidden" name="id" value={a.id} />
                        <button type="submit" name="sens" value="haut" className="discret" disabled={i === 0} aria-label={"Monter l'arrêt " + n}><IconeMonter /></button>
                        <button type="submit" name="sens" value="bas" className="discret" disabled={i === arrets.length - 1} aria-label={"Descendre l'arrêt " + n}><IconeDescendre /></button>
                      </form>
                      <form action={supprimerArret}>
                        <input type="hidden" name="id" value={a.id} />
                        <button type="submit" className="discret" aria-label={"Retirer l'adresse " + n}><IconeSupprimer />Retirer</button>
                      </form>
                    </div>
                  </li>
                );
              })}
            </ol>
            {arrets.length > 1 && <BoutonOptimiser tourneeId={id} refaire={!!tournee.optimisee_le} />}
          </>
        )}
      </section>

      <section className="panel pad">
        <h2>Faire le plein</h2>
        <p className="sub">Les stations les moins chères à moins de 2 km du départ ou d&apos;un arrêt.</p>
        <Suspense fallback={<p className="note">Recherche des prix…</p>}>
          <FairePlein points={[{ lat: tournee.depart_lat, lon: tournee.depart_lon }, ...arrets]} />
        </Suspense>
      </section>

      <section className="panel pad">
        <h2>Ajouter des adresses</h2>
        <p className="sub">En photo, en capture d&apos;écran ou à la main. Rien n&apos;est ajouté sans votre accord.</p>
        <AjoutAdresses tourneeId={id} />
      </section>

      <div className="actions">
        <BoutonSupprimer action={supprimerTournee} id={id} libelle="Supprimer cette tournée" question={"Supprimer « " + tournee.nom + " » et ses adresses ?"} />
      </div>
    </>
  );
}
