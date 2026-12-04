"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { entrepriseDuDirigeant } from "@/lib/supabase/serveur";
import { aujourdhuiParis } from "@/lib/echeances";
import { dejaEnvoye, lireEnvoi } from "@/lib/equipe";
import { CLES_COUTS_VEHICULE, ECHEANCES, lireEntreeCarnet, lireVehicule } from "@/lib/vehicules";
import { cheminDocument, dossierDocuments, lireDocument, nomDeFichier } from "@/lib/documents";

// « saisie » renvoie ce qui a été tapé : React vide le formulaire après l'envoi et le réaffiche avec.
export type EtatVehicule = { ok: boolean; message: string; saisie: Record<string, string> } | null;

const FORMAT_ID = /^[0-9a-f-]{36}$/i;
const CHAMPS = ["nom", "immatriculation", "vidange_km", ...CLES_COUTS_VEHICULE, ...ECHEANCES.map((e) => e[0])];
const REFUS = "Seul le dirigeant peut modifier les véhicules. Reconnectez-vous si besoin.";

/** Crée un véhicule, ou le modifie si le formulaire porte un « id ». */
export async function enregistrerVehicule(_: EtatVehicule, form: FormData): Promise<EtatVehicule> {
  const saisie = Object.fromEntries(CHAMPS.map((c) => [c, String(form.get(c) ?? "")]));
  const echec = (message: string) => ({ ok: false, message, saisie });
  // Tout est relu ici : une action serveur peut recevoir n'importe quoi.
  const lu = lireVehicule((c) => saisie[c]);
  if ("erreur" in lu) return echec(lu.erreur);
  const id = String(form.get("id") ?? "");
  if (id && !FORMAT_ID.test(id)) return echec("Véhicule introuvable. Rechargez la page.");

  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return echec(REFUS);

  // RLS : seuls les véhicules de l'entreprise du dirigeant peuvent changer.
  const table = supabase.from("vehicules");
  const { data, error } = id
    ? await table.update(lu.fiche).eq("id", id).select("id")
    : await table.insert({ entreprise_id: entrepriseId, ...lu.fiche }).select("id");
  if (error || !data?.length) return echec("Enregistrement impossible" + (error ? " : " + error.message : "."));
  refresh();
  return id
    ? { ok: true, message: "Véhicule enregistré.", saisie }
    : { ok: true, message: `« ${lu.fiche.nom} » est ajouté.`, saisie: {} };
}

/** Supprime le véhicule, son carnet de bord et ses signalements (la base s'en charge), ses documents et leurs photos. */
export async function supprimerVehicule(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return;
  const [{ data: fichiers }, { data: signalements }] = await Promise.all([
    supabase.storage.from("documents").list(dossierDocuments(entrepriseId, id), { limit: 1000 }),
    supabase.from("signalements").select("photos").eq("vehicule_id", id).returns<{ photos: string[] }[]>(),
  ]);
  // Les signalements partent avec le véhicule (la base s'en charge) : leurs photos aussi.
  const chemins = [...(fichiers ?? []).map((f) => cheminDocument(entrepriseId, id, f.name)), ...(signalements ?? []).flatMap((s) => s.photos)];
  if (chemins.length) await supabase.storage.from("documents").remove(chemins);
  await supabase.from("vehicules").delete().eq("id", id);
  redirect("/vehicules");
}

const CHAMPS_CARNET = ["le", "type", "km", "cout", "note"];

/** Ajoute une ligne au carnet de bord : relevé du compteur ou intervention. */
export async function ajouterAuCarnet(_: EtatVehicule, form: FormData): Promise<EtatVehicule> {
  const saisie = Object.fromEntries(CHAMPS_CARNET.map((c) => [c, String(form.get(c) ?? "")]));
  const echec = (message: string) => ({ ok: false, message, saisie });
  const vehiculeId = String(form.get("vehicule") ?? "");
  if (!FORMAT_ID.test(vehiculeId)) return echec("Véhicule introuvable. Rechargez la page.");
  const lu = lireEntreeCarnet((c) => saisie[c], aujourdhuiParis());
  if ("erreur" in lu) return echec(lu.erreur);
  const envoi = lireEnvoi(form.get("envoi"));

  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return echec(REFUS);
  // RLS et clé étrangère : la ligne ne peut porter que sur un véhicule de l'entreprise du dirigeant.
  const { error } = await supabase.from("carnet_bord").insert({ entreprise_id: entrepriseId, vehicule_id: vehiculeId, envoi, ...lu.fiche });
  if (error && !dejaEnvoye(envoi, error)) return echec("Enregistrement impossible : " + error.message);
  refresh();
  return { ok: true, message: "Noté dans le carnet de bord.", saisie: {} };
}

export async function retirerDuCarnet(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase } = await entrepriseDuDirigeant();
  // RLS : seule une ligne de l'entreprise du dirigeant disparaît ; le compteur du véhicule est recalculé par la base.
  await supabase.from("carnet_bord").delete().eq("id", id);
  refresh();
}

/** Prépare le dépôt d'un document (PDF ou image, 5 Mo au plus) : renvoie une adresse signée où le navigateur
 *  envoie le fichier tout droit au stockage, car Vercel refuse les envois de plus de 4,5 Mo. */
export async function preparerDepot(vehiculeId: string, fichier: unknown, envoi: unknown): Promise<{ erreur: string } | { url: string; nom: string }> {
  if (typeof vehiculeId !== "string" || !FORMAT_ID.test(vehiculeId)) return { erreur: "Véhicule introuvable. Rechargez la page." };
  const lu = lireDocument(fichier);
  if ("erreur" in lu) return lu;

  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return { erreur: REFUS };
  // RLS : le véhicule d'une autre entreprise ne revient pas.
  const { data: vehicule } = await supabase.from("vehicules").select("id").eq("id", vehiculeId).maybeSingle();
  if (!vehicule) return { erreur: "Véhicule introuvable. Rechargez la page." };
  // RLS du stockage vérifiée ici : seul le dirigeant de l'entreprise du chemin obtient l'adresse (valable 2 heures).
  const nom = (lireEnvoi(envoi) ?? randomUUID()) + "_" + lu.nom;
  const { data, error } = await supabase.storage.from("documents").createSignedUploadUrl(cheminDocument(entrepriseId, vehiculeId, nom));
  if (error || !data) return { erreur: "Dépôt impossible" + (error ? " : " + error.message : ".") };
  return { url: data.signedUrl, nom: nomDeFichier(nom) };
}

export async function retirerDocument(form: FormData) {
  const chemin = String(form.get("id") ?? "");
  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  // Le chemin vient du navigateur : il doit être un document d'un véhicule de cette entreprise (RLS le vérifie aussi).
  if (!entrepriseId || !chemin.startsWith(entrepriseId + "/vehicules/") || !/^[0-9a-f-]{36}\/vehicules\/[0-9a-f-]{36}\/[^/]+$/i.test(chemin)) return;
  await supabase.storage.from("documents").remove([chemin]);
  refresh();
}
