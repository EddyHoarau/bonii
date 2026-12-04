import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BoutonSupprimer } from "@/components/BoutonSupprimer";
import { entrepriseDuDirigeant } from "@/lib/supabase/serveur";
import { aujourdhuiParis, dateFr, jourParis, urgence } from "@/lib/echeances";
import { eur2, nf0 } from "@/lib/format";
import { cheminDocument, dossierDocuments, nomDeFichier } from "@/lib/documents";
import { ALERTE_VIDANGE_KM, CLES_COUTS_VEHICULE, COLONNES_VEHICULE, kmAvantVidange, libelleCarnet, type CleCout, type EntreeCarnet, type VehiculeLu } from "@/lib/vehicules";
import { FormulaireVehicule } from "../FormulaireVehicule";
import { retirerDocument, retirerDuCarnet, supprimerVehicule } from "../actions";
import { FormulaireCarnet } from "./FormulaireCarnet";
import { FormulaireDocument } from "./FormulaireDocument";
import { EntetePage } from "@/components/EntetePage";
import { resumeControle } from "@/lib/signalements";
import { COLONNES_SIGNALEMENT, ListeSignalements, liensPhotos, type LigneSignalement } from "../../signalements/ListeSignalements";

export const metadata = { title: "Véhicule · Bonii" };

export default function PageFicheVehicule({ searchParams }: PageProps<"/vehicules/fiche">) {
  return (
    <div className="app">
      <Suspense><Fiche searchParams={searchParams} /></Suspense>
    </div>
  );
}

const taille = (o: number) => (o < 1024 * 1024 ? nf0(Math.max(1, Math.round(o / 1024))) + " Ko" : nf0(Math.round(o / 104857.6) / 10) + " Mo");

/** « Dernière vidange le 3 déc. 2026 à 118 000 km » : la plus récente du carnet, ou rien. */
function derniere(entrees: (EntreeCarnet & { id: string })[], type: string, libelle: string) {
  const e = entrees.find((x) => x.type === type);
  return e ? libelle + " le " + dateFr(e.le) + (e.km !== null ? " à " + nf0(e.km) + " km" : "") : null;
}

async function Fiche({ searchParams }: { searchParams: PageProps<"/vehicules/fiche">["searchParams"] }) {
  const { id } = await searchParams;
  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  const { data: claims } = await supabase.auth.getClaims();
  if (!entrepriseId) redirect("/");

  // RLS : un véhicule d'une autre entreprise ne revient pas, comme s'il n'existait pas.
  const valide = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
  const { data: vehicule } = valide
    ? await supabase.from("vehicules").select(COLONNES_VEHICULE).eq("id", id).maybeSingle<VehiculeLu>()
    : { data: null };
  if (!valide || !vehicule) {
    return <section className="panel pad"><h2>Véhicule introuvable</h2><p className="note"><Link className="lien" href="/vehicules">Retour à mes véhicules</Link></p></section>;
  }
  const [{ data: profil }, { data: carnet }, { data: fichiers }, { data: signales }, { data: membres }] = await Promise.all([
    supabase.from("profils_couts").select(CLES_COUTS_VEHICULE.join(", ")).maybeSingle<Record<CleCout, number>>(),
    supabase.from("carnet_bord").select("id, le, type, km, cout, note").eq("vehicule_id", id)
      .order("le", { ascending: false }).order("cree_le", { ascending: false }).limit(200).returns<(EntreeCarnet & { id: string })[]>(),
    supabase.storage.from("documents").list(dossierDocuments(entrepriseId, id), { limit: 100, sortBy: { column: "created_at", order: "desc" } }),
    supabase.from("signalements").select(COLONNES_SIGNALEMENT).eq("vehicule_id", id).order("cree_le", { ascending: false }).limit(30).returns<LigneSignalement[]>(),
    supabase.from("membres").select("user_id, nom").returns<{ user_id: string; nom: string | null }[]>(),
  ]);
  const signalements = signales ?? [];
  const liensSignalements = await liensPhotos(supabase, signalements);
  // État général : le dernier contrôle visuel d'un chauffeur.
  const controle = signalements.find((s) => s.type === "controle");
  const entrees = carnet ?? [];
  const documents = (fichiers ?? []).filter((f) => f.id);
  // Liens valables une heure : le stockage reste privé, aucun lien permanent ne circule.
  const { data: liens } = documents.length
    ? await supabase.storage.from("documents").createSignedUrls(documents.map((f) => cheminDocument(entrepriseId, id, f.name)), 3600)
    : { data: [] };

  const aujourdhui = aujourdhuiParis();
  const reste = kmAvantVidange(vehicule);
  const historique = [derniere(entrees, "vidange", "Dernière vidange"), derniere(entrees, "pneus", "Derniers pneus")].filter(Boolean).join(". ");

  return (
    <>
      <EntetePage titre={vehicule.nom} sous="Échéances, carnet de bord et documents de ce véhicule. Dans le simulateur, choisissez-le pour chiffrer avec ses coûts." />
      <section className="panel pad">
        <h2>Échéances et coûts</h2>
        <FormulaireVehicule id={id} vehicule={vehicule} profil={profil ?? {}} />
      </section>

      <section className="panel pad">
        <h2>Carnet de bord</h2>
        <p className="sub">
          {vehicule.km !== null ? "Compteur : " + nf0(vehicule.km) + " km." : "Compteur pas encore relevé."}
          {historique && " " + historique + "."}
        </p>
        {vehicule.vidange_km !== null && (
          <p><span className={"echeance etat-" + (reste === null ? "ok" : urgence(reste, ALERTE_VIDANGE_KM))}>
            Prochaine vidange à {nf0(vehicule.vidange_km)} km{reste !== null && (reste < 0 ? ", dépassée de " + nf0(-reste) + " km" : ", dans " + nf0(reste) + " km")}
          </span></p>
        )}
        <FormulaireCarnet vehiculeId={id} aujourdhui={aujourdhui} />
        {entrees.length === 0 ? (
          <p className="note vide">Rien de noté pour l&apos;instant. Commencez par un relevé du compteur.</p>
        ) : (
          <ol className="liste">
            {entrees.map((e) => (
              <li key={e.id} className="ligne">
                <div className="ident">
                  <span className="nom">{libelleCarnet(e.type)}</span>
                  <span className="meta">{dateFr(e.le)}{e.km !== null && ", " + nf0(e.km) + " km"}{e.cout !== null && ", " + eur2(e.cout)}</span>
                  {e.note && <span className="meta">{e.note}</span>}
                </div>
                <BoutonSupprimer action={retirerDuCarnet} id={e.id} libelle="Retirer" question={"Retirer « " + libelleCarnet(e.type) + " » du " + dateFr(e.le) + " du carnet de bord ?"} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="panel pad">
        <h2>Signalements et état général</h2>
        <p className="sub">{controle ? "Dernier contrôle visuel le " + dateFr(jourParis(controle.cree_le)) + ". " + resumeControle(controle) + "." : "Aucun contrôle visuel pour l'instant."}</p>
        {signalements.length === 0 ? (
          <p className="note vide">Aucun signalement sur ce véhicule.</p>
        ) : (
          <ListeSignalements lignes={signalements} vehicules={new Map([[id, vehicule.nom]])} liens={liensSignalements} dirigeant userId={String(claims?.claims?.sub ?? "")}
            noms={new Map((membres ?? []).map((m) => [m.user_id, m.nom ?? "Chauffeur"]))} />
        )}
      </section>

      <section className="panel pad">
        <h2>Documents</h2>
        {documents.length === 0 ? (
          <p className="note vide">Aucun document pour l&apos;instant.</p>
        ) : (
          <ul className="liste">
            {documents.map((f, i) => (
              <li key={f.id} className="ligne">
                <div className="ident">
                  {liens?.[i]?.signedUrl
                    ? <a className="nom" href={liens[i].signedUrl} target="_blank" rel="noreferrer">{nomDeFichier(f.name)}</a>
                    : <span className="nom">{nomDeFichier(f.name)}</span>}
                  <span className="meta">{f.created_at && "Déposé le " + dateFr(f.created_at.slice(0, 10)) + ", "}{taille(Number(f.metadata?.size ?? 0))}</span>
                </div>
                <BoutonSupprimer action={retirerDocument} id={cheminDocument(entrepriseId, id, f.name)} libelle="Retirer" question={"Retirer « " + nomDeFichier(f.name) + " » ? Le fichier sera effacé."} />
              </li>
            ))}
          </ul>
        )}
        <FormulaireDocument vehiculeId={id} />
      </section>

      <div className="actions">
        <BoutonSupprimer action={supprimerVehicule} id={id} libelle="Supprimer ce véhicule" question={"Supprimer « " + vehicule.nom + " », son carnet de bord, ses signalements et ses documents ? Les simulations déjà enregistrées ne changent pas."} />
      </div>
    </>
  );
}
