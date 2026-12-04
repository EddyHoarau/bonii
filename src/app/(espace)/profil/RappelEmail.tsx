import type { clientSupabase } from "@/lib/supabase/serveur";
import { changerRappelEmail } from "./actions";

/** Arrêter ou rétablir le rappel du matin par e-mail (le lien en bas de chaque e-mail fait de même). */
export async function RappelEmail({ supabase }: { supabase: Awaited<ReturnType<typeof clientSupabase>> }) {
  // RLS : seule la ligne de la personne connectée revient.
  const { data } = await supabase.from("desabonnements_email").select("user_id").limit(1);
  const actif = !data?.length;
  return (
    <form action={changerRappelEmail} className="rappel-email">
      <p><strong>Rappel du matin par e-mail : {actif ? "activé" : "arrêté"}.</strong> Vos relances du jour et les échéances de vos véhicules, seulement quand il y en a.</p>
      <button type="submit" name="rappel" value={actif ? "non" : "oui"} className="discret">{actif ? "Ne plus le recevoir" : "Le recevoir à nouveau"}</button>
    </form>
  );
}
