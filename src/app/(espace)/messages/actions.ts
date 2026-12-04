"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { alerterDirigeantsParEmail } from "@/lib/alerte-message";
import { adresseSite } from "@/lib/rappels";
import { membreConnecte } from "@/lib/supabase/serveur";
import { dejaEnvoye, lireEnvoi, lireMessage } from "@/lib/equipe";
import { prevenir, prevenirDirigeants } from "@/lib/push";

export type EtatMessage = { ok: boolean; message: string; saisie: string } | null;

const FORMAT_ID = /^[0-9a-f-]{36}$/i;

/** Le chauffeur écrit dans son propre fil ; le dirigeant dans celui du chauffeur choisi (« fil »). */
export async function envoyerMessage(_: EtatMessage, form: FormData): Promise<EtatMessage> {
  const saisie = String(form.get("texte") ?? "");
  const echec = (message: string) => ({ ok: false, message, saisie });
  const texte = lireMessage(saisie);
  if (!texte) return echec("Écrivez un message (2 000 caractères au plus).");
  const { supabase, userId, entrepriseId, role } = await membreConnecte();
  if (!userId || !entrepriseId) return echec("Session expirée. Reconnectez-vous.");
  const fil = role === "dirigeant" ? String(form.get("fil") ?? "") : userId;
  if (!FORMAT_ID.test(fil)) return echec("Conversation introuvable. Rechargez la page.");
  // RLS : l'auteur est forcément la personne connectée ; la base refuse un fil d'une autre entreprise.
  // Le numéro d'envoi empêche qu'un message renvoyé par Next au retour du réseau soit enregistré deux fois.
  const envoi = lireEnvoi(form.get("envoi"));
  const { error } = await supabase.from("messages").insert({ entreprise_id: entrepriseId, chauffeur_id: fil, auteur_id: userId, texte, envoi });
  if (error && !dejaEnvoye(envoi, error)) return echec("Envoi impossible : " + error.message);
  // Un envoi rejoué (déjà enregistré) ne prévient pas une seconde fois.
  if (!error) {
    if (role !== "dirigeant") {
      prevenirDirigeants(entrepriseId, userId, (nom) => ({ titre: "Message de " + nom, texte, lien: "/messages?avec=" + userId }));
      const site = adresseSite((await headers()).get("origin") ?? "");
      after(() => alerterDirigeantsParEmail({ entrepriseId, chauffeurId: userId, texte, site })
        .catch((err) => console.error("Alerte de message par e-mail :", err instanceof Error ? err.message : err)));
    } else if (fil !== userId) prevenir(entrepriseId, fil, { titre: "Message de votre dirigeant", texte, lien: "/messages" });
  }
  refresh();
  return { ok: true, message: "", saisie: "" };
}
