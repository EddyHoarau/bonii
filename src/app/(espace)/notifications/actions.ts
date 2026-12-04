"use server";

import { lireAbonnement } from "@/lib/notifications";
import { membreConnecte } from "@/lib/supabase/serveur";

/** Enregistre le téléphone de la personne connectée. abonner_push (0017) vérifie l'entreprise et l'adresse d'envoi. */
export async function abonner(abonnement: unknown): Promise<boolean> {
  const a = lireAbonnement(abonnement);
  if (!a) return false;
  const { supabase, userId, entrepriseId } = await membreConnecte();
  if (!userId || !entrepriseId) return false;
  const { data, error } = await supabase.rpc("abonner_push", { entreprise: entrepriseId, adresse: a.endpoint, p256dh: a.p256dh, secret: a.auth });
  return !error && data === true;
}
