import type { Sorte } from "@/lib/rappels";
import type { clientSupabase } from "@/lib/supabase/serveur";
import { changerEmails } from "./actions";

const LIGNES: [Sorte, string, string][] = [
  ["rappels", "Rappel du matin par e-mail", "Vos relances du jour et les échéances de vos véhicules, seulement quand il y en a."],
  ["messages", "Messages des chauffeurs par e-mail", "Au premier message après 30 minutes sans échange. Les notifications sur le téléphone ne changent pas."],
];

/** Arrêter ou rétablir chaque sorte d'e-mail (le lien en bas de chaque e-mail fait de même). */
export async function EmailsDirigeant({ supabase }: { supabase: Awaited<ReturnType<typeof clientSupabase>> }) {
  // RLS : seules les lignes de la personne connectée reviennent.
  const { data } = await supabase.from("desabonnements_email").select("sorte").returns<{ sorte: Sorte }[]>();
  const arretes = new Set((data ?? []).map((x) => x.sorte));
  return (
    <div className="emails-dirigeant">
      {LIGNES.map(([sorte, titre, detail]) => {
        const actif = !arretes.has(sorte);
        return (
          <form key={sorte} action={changerEmails} className="rappel-email">
            <input type="hidden" name="sorte" value={sorte} />
            <p><strong>{titre} : {actif ? "activé" : "arrêté"}.</strong> {detail}</p>
            <button type="submit" name="recevoir" value={actif ? "non" : "oui"} className="discret">{actif ? "Ne plus le recevoir" : "Le recevoir à nouveau"}</button>
          </form>
        );
      })}
    </div>
  );
}
