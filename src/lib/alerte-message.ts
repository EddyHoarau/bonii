import "server-only";
import { envoyerEmails, type Email } from "./email";
import { apresSilence, emailMessage, lienDesabonnement } from "./rappels";
import { clientAdmin } from "./supabase/admin";

/**
 * Un chauffeur vient d'écrire : e-mail aux dirigeants qui ne s'en sont pas désabonnés, seulement si la
 * conversation était silencieuse depuis 30 minutes. Appelé après la réponse (`after`) : une erreur ici
 * ne touche jamais l'envoi du message ; elle est seulement journalisée.
 */
export async function alerterDirigeantsParEmail(p: { entrepriseId: string; chauffeurId: string; texte: string; site: string }) {
  const admin = clientAdmin(), secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET manque");
  // Les deux derniers messages du fil : le nouveau, puis celui d'avant.
  const { data: fil, error } = await admin.from("messages").select("cree_le")
    .eq("entreprise_id", p.entrepriseId).eq("chauffeur_id", p.chauffeurId).order("cree_le", { ascending: false }).limit(2);
  if (error) throw new Error("Conversation illisible");
  if (!apresSilence(fil?.[1]?.cree_le ?? null, Date.now())) return 0;

  const [m, sans, e] = await Promise.all([
    admin.from("membres").select("user_id, role, nom").eq("entreprise_id", p.entrepriseId).or("role.eq.dirigeant,user_id.eq." + p.chauffeurId)
      .returns<{ user_id: string; role: string; nom: string | null }[]>(),
    admin.from("desabonnements_email").select("user_id").eq("entreprise_id", p.entrepriseId).eq("sorte", "messages").returns<{ user_id: string }[]>(),
    admin.from("entreprises").select("nom").eq("id", p.entrepriseId).single<{ nom: string }>(),
  ]);
  if (m.error || sans.error || e.error) throw new Error("Membres, désabonnements ou entreprise illisibles");
  const chauffeur = m.data.find((x) => x.user_id === p.chauffeurId)?.nom || "Un chauffeur";
  const desabonnes = new Set(sans.data.map((x) => x.user_id));
  const dirigeants = m.data.filter((x) => x.role === "dirigeant" && x.user_id !== p.chauffeurId && !desabonnes.has(x.user_id));

  const emails: Email[] = [];
  for (const d of dirigeants) {
    const { data } = await admin.auth.admin.getUserById(d.user_id);
    const a = data.user?.email;
    // Les comptes d'essai (.invalid) n'ont pas de boîte : Resend refuserait l'envoi.
    if (!a || a.endsWith(".invalid")) continue;
    const desabonnement = lienDesabonnement(p.site, p.entrepriseId, d.user_id, secret, "messages");
    emails.push({ a, desabonnement, ...emailMessage({ chauffeur, entreprise: e.data.nom, texte: p.texte, lien: p.site + "/messages?avec=" + p.chauffeurId, desabonnement }) });
  }
  return emails.length ? envoyerEmails(emails, crypto.randomUUID()) : 0;
}
