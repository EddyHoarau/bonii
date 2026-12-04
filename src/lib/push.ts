import "server-only";
import { after } from "next/server";
import webpush from "web-push";
import { clientAdmin } from "./supabase/admin";
import { court } from "./notifications";

export type Alerte = { titre: string; texte: string; lien: string };

/** Envoie l'alerte aux téléphones abonnés de ces membres de l'entreprise. Renvoie le nombre de téléphones atteints.
 *  Clé secrète : RLS ne laisse personne lire les abonnements des autres, le serveur seul les lit. */
export async function envoyerAlerte(entrepriseId: string, destinataires: string[], alerte: Alerte): Promise<number> {
  const publique = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, privee = process.env.VAPID_PRIVATE_KEY;
  if (!publique || !privee || !destinataires.length) return 0;
  const admin = clientAdmin();
  const { data, error } = await admin.from("abonnements_push").select("endpoint, cle_p256dh, cle_auth")
    .eq("entreprise_id", entrepriseId).in("user_id", destinataires)
    .returns<{ endpoint: string; cle_p256dh: string; cle_auth: string }[]>();
  if (error) throw new Error("Abonnements illisibles : " + error.message);
  const corps = JSON.stringify({ title: court(alerte.titre, 80), body: court(alerte.texte), url: alerte.lien });
  const perimes: string[] = [];
  let atteints = 0;
  await Promise.all((data ?? []).map(async (a) => {
    try {
      await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.cle_p256dh, auth: a.cle_auth } }, corps, {
        vapidDetails: { subject: "https://bonii.vercel.app", publicKey: publique, privateKey: privee },
        TTL: 24 * 3600, timeout: 8000,
      });
      atteints++;
    } catch (e) {
      // 404 ou 410 : le téléphone s'est désabonné ou l'application a été supprimée. L'abonnement ne sert plus.
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) perimes.push(a.endpoint);
      else console.error("Notification non envoyée :", code ?? e);
    }
  }));
  if (perimes.length) await admin.from("abonnements_push").delete().in("endpoint", perimes);
  return atteints;
}

/** Après la réponse (la personne n'attend pas) : une alerte perdue ne fait jamais échouer un enregistrement. */
const plusTard = (travail: () => Promise<unknown>) => after(() => travail().catch((e) => console.error("Alerte :", e)));

/** Prévient un membre précis (le chauffeur, quand son dirigeant lui écrit). */
export const prevenir = (entrepriseId: string, userId: string, alerte: Alerte) => plusTard(() => envoyerAlerte(entrepriseId, [userId], alerte));

/** Prévient les dirigeants de l'entreprise, sauf l'auteur, de ce qu'un membre vient de déposer. */
export const prevenirDirigeants = (entrepriseId: string, auteurId: string, alerte: (nom: string) => Alerte | Promise<Alerte>) => plusTard(async () => {
  const { data, error } = await clientAdmin().from("membres").select("user_id, role, nom").eq("entreprise_id", entrepriseId)
    .returns<{ user_id: string; role: string; nom: string | null }[]>();
  if (error) throw new Error("Membres illisibles : " + error.message);
  const nom = data?.find((m) => m.user_id === auteurId)?.nom || "Un chauffeur";
  const dirigeants = (data ?? []).filter((m) => m.role === "dirigeant" && m.user_id !== auteurId).map((m) => m.user_id);
  return dirigeants.length ? envoyerAlerte(entrepriseId, dirigeants, await alerte(nom)) : 0;
});
