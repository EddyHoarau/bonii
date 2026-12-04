"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { envoyerEmails } from "@/lib/email";
import { invitationChauffeur } from "@/lib/invitation";
import { clientAdmin, compteParEmail, lienAcces } from "@/lib/supabase/admin";
import { clientSupabase, entrepriseDuDirigeant } from "@/lib/supabase/serveur";
import { lireInvitation } from "@/lib/equipe";

export type EtatEquipe = { ok: boolean; message: string; saisie: Record<string, string>; lien?: string; pour?: string } | null;

const FORMAT_ID = /^[0-9a-f-]{36}$/i;

/** Envoie le lien d'accès au chauffeur, au nom de l'entreprise ; les réponses vont au dirigeant.
 *  Faux si l'e-mail n'a pas pu partir (Resend absent ou en panne) : le dirigeant transmet alors le lien lui-même. */
async function envoyerLien(admin: ReturnType<typeof clientAdmin>, entrepriseId: string, a: string, nom: string, lien: string) {
  try {
    const [{ data: e }, { data: c }] = await Promise.all([
      admin.from("entreprises").select("nom").eq("id", entrepriseId).single<{ nom: string }>(),
      (await clientSupabase()).auth.getClaims(),
    ]);
    const entreprise = e?.nom ?? "Votre entreprise", dirigeant = c?.claims?.email as string | undefined;
    return (await envoyerEmails([{ a, ...invitationChauffeur({ nom, entreprise, lien }), au_nom_de: entreprise, repondre_a: dirigeant }], crypto.randomUUID())) > 0;
  } catch (err) {
    console.error("Invitation par e-mail :", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Le dirigeant ajoute un chauffeur à SON entreprise. Les rattachements s'écrivent avec la clé secrète, donc tout est revérifié ici. */
export async function inviterChauffeur(_: EtatEquipe, form: FormData): Promise<EtatEquipe> {
  const saisie = { nom: String(form.get("nom") ?? ""), email: String(form.get("email") ?? "") };
  const echec = (message: string) => ({ ok: false, message, saisie });
  const lu = lireInvitation((c) => saisie[c as "nom" | "email"]);
  if ("erreur" in lu) return echec(lu.erreur);

  // L'entreprise vient de la session du dirigeant, jamais du formulaire.
  const { entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return echec("Seul le dirigeant peut ajouter un chauffeur. Reconnectez-vous si besoin.");

  const admin = clientAdmin();
  const compte = await compteParEmail(admin, lu.email);
  if ("erreur" in compte) return echec("Le compte n'a pas pu être créé : " + compte.erreur + ".");
  // Un compte = une entreprise : on ne rattache pas quelqu'un qui en a déjà une (la sienne ou une autre).
  const { data: deja } = await admin.from("membres").select("entreprise_id").eq("user_id", compte.userId).limit(1);
  if (deja?.length) return echec("Cette adresse a déjà un accès à Bonii. Utilisez une autre adresse pour ce chauffeur.");

  const { error } = await admin.from("membres").insert({ entreprise_id: entrepriseId, user_id: compte.userId, role: "chauffeur", nom: lu.nom });
  if (error) return echec("Ajout impossible : " + error.message);
  const lien = await lienAcces(admin, lu.email, (await headers()).get("origin") ?? "");
  refresh();
  if (!lien) return { ok: true, message: `${lu.nom} est ajouté, mais le lien d'accès n'a pas pu être fabriqué. Utilisez « Nouveau lien » dans la liste.`, saisie: { nom: "", email: "" } };
  const envoye = await envoyerLien(admin, entrepriseId, lu.email, lu.nom, lien);
  return envoye
    ? { ok: true, message: `${lu.nom} est ajouté. Son lien d'accès est parti par e-mail à ${lu.email}. Vous pouvez aussi le lui transmettre vous-même :`, saisie: { nom: "", email: "" }, lien, pour: lu.nom }
    : { ok: true, message: `${lu.nom} est ajouté, mais l'e-mail n'a pas pu partir. Envoyez-lui son lien d'accès vous-même :`, saisie: { nom: "", email: "" }, lien, pour: lu.nom };
}

export type EtatLien = { ok: boolean; message: string; lien?: string } | null;

/** Nouveau lien d'accès pour un chauffeur de l'entreprise du dirigeant (première connexion manquée, mot de passe oublié). */
export async function lienChauffeur(_: EtatLien, form: FormData): Promise<EtatLien> {
  const userId = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(userId)) return { ok: false, message: "Chauffeur introuvable." };
  const { entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return { ok: false, message: "Seul le dirigeant peut faire cela. Reconnectez-vous si besoin." };

  // Clé secrète : on vérifie d'abord que ce compte est bien un chauffeur de CETTE entreprise.
  const admin = clientAdmin();
  const { data: m } = await admin.from("membres").select("user_id, nom").eq("entreprise_id", entrepriseId).eq("user_id", userId).eq("role", "chauffeur").maybeSingle<{ user_id: string; nom: string | null }>();
  if (!m) return { ok: false, message: "Chauffeur introuvable." };
  // L'adresse est celle du compte, jamais une adresse reçue du formulaire.
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const email = u.user?.email;
  const lien = email ? await lienAcces(admin, email, (await headers()).get("origin") ?? "") : null;
  if (!email || !lien) return { ok: false, message: "Le lien n'a pas pu être fabriqué. Réessayez." };
  return (await envoyerLien(admin, entrepriseId, email, m.nom ?? "", lien))
    ? { ok: true, message: "Nouveau lien envoyé par e-mail à " + email + ". Le voici aussi :", lien }
    : { ok: false, message: "L'e-mail n'a pas pu partir. Envoyez ce lien vous-même :", lien };
}

/** Retire un chauffeur de l'entreprise du dirigeant : ses tournées redeviennent libres, ses notes de frais et ses messages sont effacés. */
export async function retirerChauffeur(form: FormData) {
  const userId = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(userId)) return;
  const { entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return;
  // Clé secrète : le filtre sur l'entreprise du dirigeant et sur le rôle est la seule barrière, il est donc indispensable.
  await clientAdmin().from("membres").delete().eq("entreprise_id", entrepriseId).eq("user_id", userId).eq("role", "chauffeur");
  refresh();
}
