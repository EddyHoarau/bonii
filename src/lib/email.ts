import "server-only";
import { expediteur } from "./invitation";

/** Un e-mail : `desabonnement` pour les envois réguliers (rappels), `au_nom_de` affiche « Transports X via Bonii »,
 *  `repondre_a` fait aller les réponses à cette adresse plutôt qu'à Bonii. */
export type Email = { a: string; sujet: string; texte: string; html: string; desabonnement?: string; au_nom_de?: string; repondre_a?: string };

/**
 * Envoie des e-mails par lots de 100 (limite de Resend, qui compte un lot comme une seule requête).
 * La clé `idempotence` rend un second envoi identique sans effet : si Vercel lance deux fois la tâche
 * du matin, personne ne reçoit deux e-mails. Sans clé Resend ni expéditeur, rien ne part.
 */
export async function envoyerEmails(emails: Email[], idempotence: string): Promise<number> {
  const cle = process.env.RESEND_API_KEY, de = process.env.EMAIL_EXPEDITEUR;
  if (!cle || !de) throw new Error("RESEND_API_KEY ou EMAIL_EXPEDITEUR manque");
  let envoyes = 0;
  for (let i = 0; i < emails.length; i += 100) {
    const lot = emails.slice(i, i + 100);
    const rep = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: "Bearer " + cle, "Content-Type": "application/json", "Idempotency-Key": idempotence + "-" + i / 100 },
      body: JSON.stringify(lot.map((m) => ({
        from: expediteur(de, m.au_nom_de), to: [m.a], subject: m.sujet, text: m.texte, html: m.html,
        ...(m.repondre_a && { reply_to: m.repondre_a }),
        // « Se désabonner » en un clic dans Gmail, Outlook et Apple Mail (RFC 8058).
        ...(m.desabonnement && { headers: { "List-Unsubscribe": "<" + m.desabonnement + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
      }))),
      signal: AbortSignal.timeout(15_000),
    });
    // 409 : la même clé a déjà servi aujourd'hui avec un autre contenu ; le lot est déjà parti.
    if (rep.status === 409) continue;
    if (!rep.ok) throw new Error("Resend a refusé l'envoi (" + rep.status + ") : " + (await rep.text()).slice(0, 300));
    envoyes += lot.length;
  }
  return envoyes;
}
