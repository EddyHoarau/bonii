import { dateFr, jourParis } from "@/lib/echeances";
import { nf0 } from "@/lib/format";
import { IconeFait } from "@/lib/icones";
import { STATUTS_SIGNALEMENT, etatSignalement, libelleSignalement, libelleUrgence, resumeControle, type PointControle, type StatutSignalement } from "@/lib/signalements";
import type { clientSupabase } from "@/lib/supabase/serveur";
import { heureParis } from "@/lib/tournees";
import { changerStatut, reglerSignalement } from "./actions";
import { ReponseSignalement } from "./ReponseSignalement";

export type LigneSignalement = {
  id: string; vehicule_id: string; auteur_id: string | null; type: string; urgence: string | null; km: number | null; note: string | null;
  photos: string[]; statut: StatutSignalement; a_traiter: boolean; cree_le: string;
} & Record<PointControle, boolean | null>;

export const COLONNES_SIGNALEMENT = "id, vehicule_id, auteur_id, type, urgence, carrosserie, vitrage, interieur, equipements, km, note, photos, statut, a_traiter, cree_le";

/** Liens d'une heure vers les photos : le stockage reste privé (RLS : le dirigeant voit tout, le chauffeur ses photos). */
export async function liensPhotos(supabase: Awaited<ReturnType<typeof clientSupabase>>, lignes: LigneSignalement[]) {
  const chemins = lignes.flatMap((s) => s.photos);
  if (!chemins.length) return new Map<string, string>();
  const { data } = await supabase.storage.from("documents").createSignedUrls(chemins, 3600);
  return new Map((data ?? []).flatMap((l) => (l.path && l.signedUrl ? [[l.path, l.signedUrl] as const] : [])));
}

/** Liste des signalements. Le dirigeant voit l'auteur et peut suivre, régler, répondre. */
export function ListeSignalements({ lignes, vehicules, noms, liens, dirigeant, userId }: {
  lignes: LigneSignalement[]; vehicules: Map<string, string>; noms: Map<string, string>; liens: Map<string, string>; dirigeant: boolean; userId: string;
}) {
  return (
    <ul className="liste">
      {lignes.map((s) => {
        const ouvert = s.a_traiter && s.statut !== "regle";
        return (
          <li key={s.id} className={"ligne etat-" + etatSignalement(s)}>
            <div className="ident">
              <span className="nom">{libelleSignalement(s.type)}, {vehicules.get(s.vehicule_id) ?? "véhicule retiré"}</span>
              <span className="meta">{[
                dateFr(jourParis(s.cree_le)) + " à " + heureParis(s.cree_le),
                dirigeant && (s.auteur_id ? (s.auteur_id === userId ? "par vous" : "par " + (noms.get(s.auteur_id) ?? "un chauffeur")) : "par un ancien membre"),
                s.type === "controle" ? resumeControle(s) : libelleUrgence(s.urgence),
                s.km !== null && nf0(s.km) + " km",
              ].filter(Boolean).join(", ")}</span>
              {s.note && <span className="meta">« {s.note} »</span>}
              {s.photos.length > 0 && (
                <span className="vignettes">
                  {s.photos.map((p, i) => liens.get(p) && (
                    <a key={p} href={liens.get(p)} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- lien signé d'une heure : rien à optimiser ni à garder en cache */}
                      <img src={liens.get(p)} alt={"Photo " + (i + 1)} loading="lazy" width={72} height={72} />
                    </a>
                  ))}
                </span>
              )}
              {dirigeant && ouvert && s.auteur_id && s.auteur_id !== userId && <ReponseSignalement id={s.id} />}
            </div>
            <span className="echeance">{s.a_traiter ? STATUTS_SIGNALEMENT[s.statut] : "Rien à signaler"}</span>
            {dirigeant && ouvert ? (
              <div className="actions">
                {s.statut === "nouveau" && (
                  <form action={changerStatut}>
                    <input type="hidden" name="id" value={s.id} />
                    <button type="submit" name="statut" value="en_cours" className="discret">Pris en charge</button>
                  </form>
                )}
                <form action={reglerSignalement} className="regler">
                  <input type="hidden" name="id" value={s.id} />
                  <label><input type="checkbox" name="carnet" value="oui" defaultChecked /> Noter au carnet</label>
                  <span className="box petit"><input name="cout" inputMode="decimal" placeholder="Coût" aria-label="Coût de l'intervention" /><span>€</span></span>
                  <button type="submit" className="discret"><IconeFait />Réglé</button>
                </form>
              </div>
            ) : <span />}
          </li>
        );
      })}
    </ul>
  );
}
