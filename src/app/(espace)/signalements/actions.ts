"use server";

import { refresh } from "next/cache";
import { membreConnecte } from "@/lib/supabase/serveur";
import { aujourdhuiParis, dateFr, jourParis } from "@/lib/echeances";
import { dejaEnvoye, lireEnvoi, lireMessage } from "@/lib/equipe";
import { prevenir, prevenirDirigeants } from "@/lib/push";
import { MAX_PHOTOS_SIGNALEMENT, POINTS_CONTROLE, TAILLE_MAX_PHOTO, TYPE_CARNET_POUR, cheminPhoto, estStatutSignalement, libelleSignalement, libelleUrgence, lireSignalement, resumeControle, type TypeSignalement } from "@/lib/signalements";

export type EtatSignalement = { ok: boolean; message: string; saisie: Record<string, string> } | null;

const FORMAT_ID = /^[0-9a-f-]{36}$/i;
const CHAMPS = ["vehicule", "type", "urgence", "carrosserie", "vitrage", "interieur", "equipements", "km", "note"];

/** Un membre signale un problème ou rend un contrôle visuel, avec 4 photos au plus (déjà réduites par le navigateur). */
export async function envoyerSignalement(_: EtatSignalement, form: FormData): Promise<EtatSignalement> {
  const saisie = Object.fromEntries(CHAMPS.map((c) => [c, String(form.get(c) ?? "")]));
  const echec = (message: string) => ({ ok: false, message, saisie });
  if (!FORMAT_ID.test(saisie.vehicule)) return echec("Choisissez le véhicule.");
  const lu = lireSignalement((c) => saisie[c]);
  if ("erreur" in lu) return echec(lu.erreur);
  const photos = form.getAll("photos").filter((p): p is File => p instanceof Blob && p.size > 0);
  if (photos.length > MAX_PHOTOS_SIGNALEMENT) return echec("Joignez " + MAX_PHOTOS_SIGNALEMENT + " photos au plus.");
  if (photos.some((p) => p.type !== "image/jpeg" || p.size > TAILLE_MAX_PHOTO)) return echec("Une photo est trop lourde ou dans un format inattendu. Réessayez.");

  const { supabase, userId, entrepriseId } = await membreConnecte();
  if (!userId || !entrepriseId) return echec("Session expirée. Reconnectez-vous.");
  // Le numéro d'envoi est dans le nom des photos et sur la ligne : un envoi rejoué par Next au retour du réseau ne crée pas de doublon.
  const envoi = lireEnvoi(form.get("envoi")) ?? crypto.randomUUID();
  const chemins = photos.map((_, i) => cheminPhoto(entrepriseId, userId, envoi, i + 1));
  for (const [i, p] of photos.entries()) {
    // RLS du stockage : chacun ne dépose que dans son propre dossier.
    const { error } = await supabase.storage.from("documents").upload(chemins[i], p, { contentType: "image/jpeg" });
    if (error && !/already exists/i.test(error.message)) return echec("Envoi des photos impossible : " + error.message);
  }
  // RLS : signalement au nom de la personne connectée, dans son entreprise, sur un véhicule de cette entreprise (clé étrangère).
  const { error } = await supabase.from("signalements").insert({ entreprise_id: entrepriseId, vehicule_id: saisie.vehicule, auteur_id: userId, envoi, photos: chemins, ...lu.fiche });
  if (error && !dejaEnvoye(envoi, error)) return echec("Enregistrement impossible : " + error.message);
  // Un contrôle où tout va bien n'est qu'un historique : personne n'est dérangé.
  const f = lu.fiche, controle = f.type === "controle";
  if (!error && (!controle || POINTS_CONTROLE.some(([p]) => f[p] === false))) {
    prevenirDirigeants(entrepriseId, userId, async (nom) => {
      const { data } = await supabase.rpc("vehicules_equipe");
      const vehicule = ((data ?? []) as { id: string; nom: string }[]).find((v) => v.id === saisie.vehicule)?.nom ?? "véhicule";
      return {
        titre: (controle ? "Contrôle visuel" : libelleSignalement(f.type)) + ", " + vehicule,
        texte: [nom, controle ? resumeControle(f) : libelleUrgence(f.urgence), f.note].filter(Boolean).join(". "),
        lien: "/signalements",
      };
    });
  }
  refresh();
  return {
    ok: true,
    message: lu.fiche.type === "controle" ? "Contrôle enregistré. Merci." : "Signalement envoyé. Votre dirigeant le voit dans Bonii.",
    saisie: { vehicule: saisie.vehicule },
  };
}

/** Le dirigeant passe un signalement « en cours » ou le remet à « nouveau ». RLS : seul le statut change, et seulement chez lui. */
export async function changerStatut(form: FormData) {
  const id = String(form.get("id") ?? ""), statut = form.get("statut");
  if (!FORMAT_ID.test(id) || !estStatutSignalement(statut) || statut === "regle") return;
  const { supabase, role } = await membreConnecte();
  if (role !== "dirigeant") return;
  await supabase.from("signalements").update({ statut }).eq("id", id);
  refresh();
}

/** Le dirigeant règle un signalement ; s'il le demande, l'intervention entre au carnet de bord du véhicule, une seule fois. */
export async function reglerSignalement(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase, role, entrepriseId } = await membreConnecte();
  if (role !== "dirigeant" || !entrepriseId) return;
  const { data: s } = await supabase.from("signalements").select("id, vehicule_id, type, note, cree_le").eq("id", id)
    .maybeSingle<{ id: string; vehicule_id: string; type: TypeSignalement; note: string | null; cree_le: string }>();
  if (!s) return;
  if (form.get("carnet") === "oui") {
    const brut = String(form.get("cout") ?? "").trim().replace(",", "."), cout = Number(brut);
    const { data: v } = await supabase.from("vehicules").select("km").eq("id", s.vehicule_id).maybeSingle<{ km: number | null }>();
    // Index unique (entreprise, signalement) : un second clic ou un envoi rejoué n'ajoute pas de deuxième ligne.
    const { error } = await supabase.from("carnet_bord").insert({
      entreprise_id: entrepriseId, vehicule_id: s.vehicule_id, le: aujourdhuiParis(), type: TYPE_CARNET_POUR[s.type], km: v?.km ?? null,
      cout: brut !== "" && Number.isFinite(cout) && cout >= 0 && cout <= 1_000_000 ? cout : null,
      note: (libelleSignalement(s.type) + " signalé le " + dateFr(jourParis(s.cree_le)) + (s.note ? " : " + s.note : "")).slice(0, 1000),
      signalement_id: s.id,
    });
    if (error && error.code !== "23505") return;
  }
  await supabase.from("signalements").update({ statut: "regle" }).eq("id", id);
  refresh();
}

/** Réponse du dirigeant : elle arrive dans le fil de messages du chauffeur, avec le rappel du signalement. */
export async function repondreSignalement(form: FormData): Promise<boolean> {
  const id = String(form.get("id") ?? ""), texte = lireMessage(form.get("texte"));
  if (!FORMAT_ID.test(id) || !texte) return false;
  const { supabase, userId, role, entrepriseId } = await membreConnecte();
  if (role !== "dirigeant" || !userId || !entrepriseId) return false;
  const { data: s } = await supabase.from("signalements").select("auteur_id, type, cree_le").eq("id", id)
    .maybeSingle<{ auteur_id: string | null; type: string; cree_le: string }>();
  // Pas de fil de messages avec soi-même : le dirigeant qui signale lui-même ne se répond pas.
  if (!s?.auteur_id || s.auteur_id === userId) return false;
  const message = ("À propos de votre signalement du " + dateFr(jourParis(s.cree_le)) + " (" + libelleSignalement(s.type).toLowerCase() + ") : " + texte).slice(0, 2000);
  const envoi = lireEnvoi(form.get("envoi"));
  // RLS : le dirigeant n'écrit que dans les fils de son entreprise.
  const { error } = await supabase.from("messages").insert({ entreprise_id: entrepriseId, chauffeur_id: s.auteur_id, auteur_id: userId, texte: message, envoi });
  if (error && !dejaEnvoye(envoi, error)) return false;
  if (!error) prevenir(entrepriseId, s.auteur_id, { titre: "Message de votre dirigeant", texte: message, lien: "/messages" });
  refresh();
  return true;
}
