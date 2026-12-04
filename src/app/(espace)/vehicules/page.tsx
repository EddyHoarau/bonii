import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { clientSupabase } from "@/lib/supabase/serveur";
import { aujourdhuiParis, dateFr, delai, joursAvant, urgence } from "@/lib/echeances";
import { nf0 } from "@/lib/format";
import { ALERTE_ECHEANCE, ALERTE_VIDANGE_KM, CLES_COUTS_VEHICULE, COLONNES_VEHICULE, ECHEANCES, kmAvantVidange, type CleCout, type VehiculeLu } from "@/lib/vehicules";
import { FormulaireVehicule } from "./FormulaireVehicule";
import { EntetePage } from "@/components/EntetePage";

export const metadata = { title: "Mes véhicules · Bonii" };

export default function PageVehicules() {
  return (
    <div className="app">
      <EntetePage titre="Mes véhicules" sous="Les échéances passent à l&apos;orange 30 jours avant, au rouge une fois dépassées." />
      <Suspense><Contenu /></Suspense>
    </div>
  );
}

// La ligne prend la couleur de l'échéance la plus pressante (barre à gauche si orange ou rouge).
const ORDRE = ["ok", "warn", "bad"] as const;
function plusUrgente(v: VehiculeLu, aujourdhui: string) {
  const reste = kmAvantVidange(v);
  return ECHEANCES.reduce<(typeof ORDRE)[number]>((pire, [cle]) => {
    const d = v[cle];
    const u = d ? urgence(joursAvant(d, aujourdhui), ALERTE_ECHEANCE) : "ok";
    return ORDRE.indexOf(u) > ORDRE.indexOf(pire) ? u : pire;
  }, reste === null ? "ok" : urgence(reste, ALERTE_VIDANGE_KM));
}

async function Contenu() {
  const supabase = await clientSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/connexion");

  // RLS : seuls les véhicules de l'entreprise du dirigeant reviennent (rien pour un chauffeur).
  const [{ data }, { data: profil }] = await Promise.all([
    supabase.from("vehicules").select("id, " + COLONNES_VEHICULE).order("nom").returns<(VehiculeLu & { id: string })[]>(),
    supabase.from("profils_couts").select(CLES_COUTS_VEHICULE.join(", ")).maybeSingle<Record<CleCout, number>>(),
  ]);
  const vehicules = data ?? [];
  const aujourdhui = aujourdhuiParis();

  return (
    <>
      <section className="panel pad">
        {vehicules.length === 0 ? (
          <p className="note vide">Aucun véhicule. Ajoutez le premier ci-dessous.</p>
        ) : (
          <ul className="liste">
            {vehicules.map((v) => (
              <li key={v.id} className={"ligne etat-" + plusUrgente(v, aujourdhui)}>
                <div className="ident">
                  <Link className="nom" href={"/vehicules/fiche?id=" + v.id}>{v.nom}</Link>
                  <span className="meta">{v.immatriculation ?? "Immatriculation non renseignée"}{v.km !== null && ", " + nf0(v.km) + " km"}</span>
                </div>
                <div className="echeances">
                  {ECHEANCES.map(([cle, libelle]) => {
                    const d = v[cle];
                    if (!d) return null;
                    const j = joursAvant(d, aujourdhui);
                    return <span key={cle} className={"echeance etat-" + urgence(j, ALERTE_ECHEANCE)}>{libelle} : {dateFr(d)}, {delai(j)}</span>;
                  })}
                  {v.vidange_km !== null && (() => {
                    const reste = kmAvantVidange(v);
                    return <span className={"echeance etat-" + (reste === null ? "ok" : urgence(reste, ALERTE_VIDANGE_KM))}>
                      Vidange : à {nf0(v.vidange_km)} km{reste !== null && (reste < 0 ? ", dépassée de " + nf0(-reste) + " km" : ", dans " + nf0(reste) + " km")}
                    </span>;
                  })()}
                  {ECHEANCES.every(([cle]) => !v[cle]) && v.vidange_km === null && <span className="meta">Aucune échéance renseignée</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel pad">
        <h2>Ajouter un véhicule</h2>
        <p className="sub">Le nom suffit. Dates et coûts se complètent quand vous voulez.</p>
        <FormulaireVehicule profil={profil ?? {}} />
      </section>
    </>
  );
}
