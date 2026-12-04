"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { clientSupabase, entrepriseDuDirigeant } from "@/lib/supabase/serveur";
import { aujourdhuiParis } from "@/lib/echeances";
import { dejaEnvoye, lireEnvoi } from "@/lib/equipe";
import { MAX_ARRETS, MAX_PHOTOS, RETENTION_JOURS, cleAdresse, lignesAdresses, etatLivraison, lireOptimisation, lireTournee, regrouperAdresses, reprise, requeteOptimisation, type EtatLivraison, type ModeArrivee } from "@/lib/tournees";
import { geocoderTout, lirePhotosIA, ordreDePassage } from "@/lib/services";

// « saisie » renvoie ce qui a été tapé : React vide le formulaire après l'envoi et le réaffiche avec.
export type EtatTournee = { ok: boolean; message: string; saisie: Record<string, string> } | null;
export type Retour = { ok: boolean; message: string };

const FORMAT_ID = /^[0-9a-f-]{36}$/i;
const CHAMPS = ["nom", "jour", "depart", "heure_depart", "minutes_par_colis", "arrivee_mode", "arrivee"];
const FORMAT_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const REFUS = "Seul le dirigeant peut préparer une tournée. Reconnectez-vous si besoin.";
const PANNE_ADRESSES = "Le service d'adresses ne répond pas. Réessayez dans un instant.";

type Supabase = Awaited<ReturnType<typeof entrepriseDuDirigeant>>["supabase"];

/** Les adresses, les colis, un horaire ou l'ordre ont changé : le calcul et les heures d'arrivée ne valent plus. */
async function perimer(supabase: Supabase, tourneeId: string) {
  await supabase.from("tournees").update({ optimisee_le: null, km: null, duree_minutes: null, fin: null }).eq("id", tourneeId);
  await supabase.from("arrets").update({ arrivee: null }).eq("tournee_id", tourneeId);
}

export async function creerTournee(_: EtatTournee, form: FormData): Promise<EtatTournee> {
  const saisie = Object.fromEntries(CHAMPS.map((c) => [c, String(form.get(c) ?? "")]));
  const echec = (message: string) => ({ ok: false, message, saisie });
  // Tout est relu ici : une action serveur peut recevoir n'importe quoi.
  const lu = lireTournee((c) => saisie[c]);
  if ("erreur" in lu) return echec(lu.erreur);
  const envoi = lireEnvoi(form.get("envoi"));

  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return echec(REFUS);

  const positions = await geocoderTout(lu.fiche.arrivee ? [lu.fiche.depart, lu.fiche.arrivee] : [lu.fiche.depart]);
  if (!positions) return echec(PANNE_ADRESSES);
  const [depart, arrivee] = positions;
  if (!depart) return echec("Adresse de départ introuvable. Indiquez le numéro, la rue, le code postal et la ville.");
  if (lu.fiche.arrivee && !arrivee) return echec("Adresse d'arrivée introuvable. Indiquez le numéro, la rue, le code postal et la ville.");
  // Adresse comprise autrement que tapée : on la montre et on ne crée la tournée qu'au second envoi, sans changement.
  const douteuses = [
    !depart.fiable && "l'adresse de départ est comprise comme « " + depart.reconnue + " »",
    arrivee && !arrivee.fiable && "l'adresse d'arrivée est comprise comme « " + arrivee.reconnue + " »",
  ].filter(Boolean);
  // Pas de retour à la ligne : le navigateur le transforme à l'envoi du formulaire.
  const verifiees = lu.fiche.depart + " | " + (lu.fiche.arrivee ?? "");
  if (douteuses.length && String(form.get("confirme") ?? "") !== verifiees) {
    return { ok: false, message: "À vérifier : " + douteuses.join(" et ") + ". Corrigez, ou cliquez à nouveau sur « Créer la tournée » si c'est bon.", saisie: { ...saisie, confirme: verifiees } };
  }

  // Données personnelles : les tournées de plus de 7 jours de l'entreprise sont effacées ici, arrêts compris
  // (en plus de la purge de nuit de la migration 0006, si elle est programmée).
  const limite = new Date(Date.parse(aujourdhuiParis()) - RETENTION_JOURS * 86_400_000).toISOString().slice(0, 10);
  await supabase.from("tournees").delete().eq("entreprise_id", entrepriseId).lt("jour", limite);
  await supabase.from("envois").delete().lt("cree_le", limite); // RLS : seulement les numéros du dirigeant

  const { data, error } = await supabase.from("tournees")
    .insert({
      entreprise_id: entrepriseId, envoi, ...lu.fiche, depart: depart.reconnue || lu.fiche.depart, depart_lat: depart.lat, depart_lon: depart.lon,
      ...(lu.fiche.arrivee && arrivee ? { arrivee: arrivee.reconnue || lu.fiche.arrivee, arrivee_lat: arrivee.lat, arrivee_lon: arrivee.lon } : {}),
    })
    .select("id").maybeSingle();
  // Tournée renvoyée par Next au retour du réseau : elle existe déjà, on y va.
  if (error && dejaEnvoye(envoi, error)) {
    const { data: deja } = await supabase.from("tournees").select("id").eq("entreprise_id", entrepriseId).eq("envoi", envoi!).maybeSingle();
    if (deja) redirect("/tournees/fiche?id=" + deja.id);
  }
  if (error || !data) return echec("Enregistrement impossible" + (error ? " : " + error.message : "."));
  redirect("/tournees/fiche?id=" + data.id);
}

export async function supprimerTournee(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase } = await entrepriseDuDirigeant();
  await supabase.from("tournees").delete().eq("id", id);
  redirect("/tournees");
}

/** Confie la tournée à un chauffeur de l'entreprise, ou à personne. */
export async function affecterChauffeur(form: FormData) {
  const id = String(form.get("id") ?? ""), chauffeur = String(form.get("chauffeur") ?? "");
  if (!FORMAT_ID.test(id) || (chauffeur && !FORMAT_ID.test(chauffeur))) return;
  const { supabase } = await entrepriseDuDirigeant();
  // RLS : seule une tournée de l'entreprise du dirigeant change ; la base refuse un chauffeur d'une autre entreprise.
  await supabase.from("tournees").update({ chauffeur_id: chauffeur || null }).eq("id", id);
  refresh();
}

export async function affecterVehicule(form: FormData) {
  const id = String(form.get("id") ?? ""), vehicule = String(form.get("vehicule") ?? "");
  if (!FORMAT_ID.test(id) || (vehicule && !FORMAT_ID.test(vehicule))) return;
  const { supabase } = await entrepriseDuDirigeant();
  // RLS : seule une tournée de l'entreprise du dirigeant change ; la base refuse un véhicule d'une autre entreprise.
  await supabase.from("tournees").update({ vehicule_id: vehicule || null }).eq("id", id);
  refresh();
}

/** Lit les adresses sur des photos déjà réduites par le navigateur. Rien n'est enregistré : le dirigeant vérifie d'abord. */
export async function lirePhotos(form: FormData): Promise<{ adresses: string[] } | { erreur: string }> {
  const { entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return { erreur: REFUS };
  const photos = form.getAll("photos").filter((p): p is File => p instanceof Blob);
  if (photos.length < 1 || photos.length > MAX_PHOTOS) return { erreur: "Envoyez de 1 à " + MAX_PHOTOS + " photos à la fois." };
  if (photos.some((p) => p.type !== "image/jpeg" || p.size > 1_500_000)) return { erreur: "Photo trop lourde ou dans un format inattendu. Réessayez." };
  return lirePhotosIA(await Promise.all(photos.map(async (p) => ({ type: p.type, base64: Buffer.from(await p.arrayBuffer()).toString("base64") }))));
}

/** Ajoute à la tournée les adresses vérifiées (une par ligne) et cherche leur position. */
export async function ajouterAdresses(tourneeId: string, texte: string, envoi?: unknown): Promise<Retour> {
  if (typeof tourneeId !== "string" || !FORMAT_ID.test(tourneeId) || typeof texte !== "string") return { ok: false, message: "Tournée introuvable. Rechargez la page." };
  const groupes = regrouperAdresses(texte.slice(0, 60_000));
  if (groupes.length === 0) return { ok: false, message: "Saisissez au moins une adresse, une par ligne." };

  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return { ok: false, message: REFUS };
  // RLS : la tournée d'une autre entreprise ne revient pas.
  const { data: tournee } = await supabase.from("tournees").select("id").eq("id", tourneeId).maybeSingle();
  if (!tournee) return { ok: false, message: "Tournée introuvable. Rechargez la page." };
  const { data: existants } = await supabase.from("arrets").select("id, adresse, colis, ordre").eq("tournee_id", tourneeId)
    .returns<{ id: string; adresse: string; colis: number; ordre: number }[]>();
  const deja = existants ?? [];
  // Une adresse déjà dans la tournée gagne des colis au lieu de faire un second arrêt.
  const parAdresse = new Map(deja.map((a) => [cleAdresse(a.adresse), a]));
  const enPlus = groupes.filter((g) => parAdresse.has(cleAdresse(g.adresse)));
  const nouvelles = groupes.filter((g) => !parAdresse.has(cleAdresse(g.adresse)));
  if (deja.length + nouvelles.length > MAX_ARRETS) return { ok: false, message: "Une tournée compte " + MAX_ARRETS + " arrêts au plus (" + deja.length + " déjà saisis)." };

  const positions = nouvelles.length ? await geocoderTout(nouvelles.map((g) => g.adresse)) : [];
  if (!positions) return { ok: false, message: PANNE_ADRESSES };
  // Numéro inscrit avant d'écrire : un ajout renvoyé par Next au retour du réseau ne double pas les colis.
  // shortcut: si le serveur s'arrête net entre l'inscription et l'écriture, le renvoi dit « ajoutées » à tort ; rare, visible sur la fiche.
  const numero = lireEnvoi(envoi);
  if (numero) {
    const { error } = await supabase.from("envois").insert({ envoi: numero });
    if (error) return dejaEnvoye(numero, error) ? { ok: true, message: "Adresses ajoutées." } : { ok: false, message: "Enregistrement impossible : " + error.message };
  }
  const suite = Math.max(0, ...deja.map((a) => a.ordre));
  const envois = [
    ...enPlus.map((g) => { const a = parAdresse.get(cleAdresse(g.adresse))!; return supabase.from("arrets").update({ colis: Math.min(999, a.colis + g.colis), livre_le: null, absent_le: null }).eq("id", a.id); }),
    ...(nouvelles.length ? [supabase.from("arrets").insert(nouvelles.map((g, i) => {
      const p = positions[i];
      return { entreprise_id: entrepriseId, tournee_id: tourneeId, adresse: g.adresse, colis: Math.min(999, g.colis), reconnue: p?.reconnue ?? null, lat: p?.lat ?? null, lon: p?.lon ?? null, fiable: p?.fiable ?? false, ordre: suite + i + 1 };
    }))] : []),
  ];
  const erreur = (await Promise.all(envois)).find((r) => r.error)?.error;
  if (erreur) {
    if (numero) await supabase.from("envois").delete().eq("envoi", numero);
    return { ok: false, message: "Enregistrement impossible : " + erreur.message };
  }
  await perimer(supabase, tourneeId);
  refresh();
  const colis = groupes.reduce((n, g) => n + g.colis, 0), douteuses = positions.filter((p) => !p?.fiable).length;
  return {
    ok: true,
    message: colis + (colis > 1 ? " colis ajoutés" : " colis ajouté") + " : " + nouvelles.length + (nouvelles.length > 1 ? " nouveaux arrêts" : " nouvel arrêt")
      + (enPlus.length ? ", " + enPlus.length + (enPlus.length > 1 ? " arrêts déjà prévus complétés" : " arrêt déjà prévu complété") : "")
      + (douteuses ? ", dont " + douteuses + " à vérifier." : "."),
  };
}

/** Plus ou moins un colis sur un arrêt (1 au moins). */
export async function changerColis(form: FormData) {
  const id = String(form.get("id") ?? ""), pas = Number(form.get("pas"));
  if (!FORMAT_ID.test(id) || (pas !== 1 && pas !== -1)) return;
  const { supabase } = await entrepriseDuDirigeant();
  const { data } = await supabase.from("arrets").select("tournee_id, colis").eq("id", id).maybeSingle<{ tournee_id: string; colis: number }>();
  if (!data) return;
  const colis = Math.min(999, Math.max(1, data.colis + pas));
  if (colis === data.colis) return;
  await supabase.from("arrets").update({ colis }).eq("id", id);
  await perimer(supabase, data.tournee_id);
  refresh();
}

/** « Livrer avant » une heure, « avant midi » d'un geste, ou sans horaire. */
export async function changerAvant(form: FormData) {
  const id = String(form.get("id") ?? ""), rapide = String(form.get("rapide") ?? ""), saisie = String(form.get("avant") ?? "").slice(0, 5);
  const avant = rapide === "aucun" ? null : rapide === "midi" ? "12:00" : saisie;
  if (!FORMAT_ID.test(id) || (avant !== null && !FORMAT_HEURE.test(avant))) return;
  const { supabase } = await entrepriseDuDirigeant();
  const { data } = await supabase.from("arrets").update({ avant }).eq("id", id).select("tournee_id").maybeSingle();
  if (data) await perimer(supabase, data.tournee_id as string);
  refresh();
}

/** Monte ou descend un arrêt d'une place (ordre choisi à la main). Les heures calculées ne valent plus. */
export async function deplacerArret(form: FormData) {
  const id = String(form.get("id") ?? ""), sens = String(form.get("sens") ?? "");
  if (!FORMAT_ID.test(id) || (sens !== "haut" && sens !== "bas")) return;
  const { supabase } = await entrepriseDuDirigeant();
  const { data: arret } = await supabase.from("arrets").select("tournee_id").eq("id", id).maybeSingle<{ tournee_id: string }>();
  if (!arret) return;
  const { data: liste } = await supabase.from("arrets").select("id, ordre").eq("tournee_id", arret.tournee_id).order("ordre").order("cree_le")
    .returns<{ id: string; ordre: number }[]>();
  const tous = liste ?? [], i = tous.findIndex((a) => a.id === id), j = sens === "haut" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= tous.length) return;
  [tous[i], tous[j]] = [tous[j], tous[i]];
  // On renumérote tout : des rangs égaux ou troués (ajouts successifs) ne gênent plus.
  await Promise.all(tous.map((a, k) => (a.ordre === k + 1 ? null : supabase.from("arrets").update({ ordre: k + 1 }).eq("id", a.id))));
  await perimer(supabase, arret.tournee_id);
  refresh();
}

export async function corrigerArret(form: FormData) {
  const id = String(form.get("id") ?? ""), adresse = lignesAdresses(String(form.get("adresse") ?? ""))[0];
  if (!FORMAT_ID.test(id) || !adresse) return;
  const { supabase } = await entrepriseDuDirigeant();
  const positions = await geocoderTout([adresse]);
  if (!positions) return; // service en panne : on ne touche à rien
  const p = positions[0];
  const { data } = await supabase.from("arrets")
    .update({ adresse, reconnue: p?.reconnue ?? null, lat: p?.lat ?? null, lon: p?.lon ?? null, fiable: p?.fiable ?? false })
    .eq("id", id).select("tournee_id").maybeSingle();
  if (data) await perimer(supabase, data.tournee_id as string);
  refresh();
}

const MESSAGE_ETAT: Record<EtatLivraison, string> = { livre: "Arrêt livré.", absent: "Arrêt marqué absent.", a_livrer: "Arrêt remis à livrer." };

/**
 * Marque un arrêt livré, absent, ou de nouveau à livrer. Appelée par le chauffeur comme par le dirigeant :
 * c'est la fonction marquer_arret de la base (migration 0011) qui vérifie que la tournée est la sienne.
 */
export async function marquerArret(id: string, etat: EtatLivraison): Promise<Retour> {
  if (typeof id !== "string" || !FORMAT_ID.test(id) || !Object.hasOwn(MESSAGE_ETAT, etat)) return { ok: false, message: "Arrêt inconnu." };
  const supabase = await clientSupabase();
  const { data, error } = await supabase.rpc("marquer_arret", { arret: id, etat });
  if (error || data !== true) return { ok: false, message: "Enregistrement impossible. Rechargez la page et réessayez." };
  refresh();
  return { ok: true, message: MESSAGE_ETAT[etat] };
}

/** Le dirigeant confirme qu'une adresse signalée « à vérifier » est la bonne. La position ne change pas, le calcul reste valable. */
export async function validerArret(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return;
  // Une adresse introuvable n'a pas de position : il n'y a rien à valider.
  await supabase.from("arrets").update({ fiable: true }).eq("id", id).not("lat", "is", null);
  refresh();
}

export async function supprimerArret(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return;
  const { supabase } = await entrepriseDuDirigeant();
  const { data } = await supabase.from("arrets").delete().eq("id", id).select("tournee_id").maybeSingle();
  if (data) await perimer(supabase, data.tournee_id as string);
  refresh();
}

/**
 * Calcule l'ordre de passage des arrêts qui restent à livrer et qui ont une position, et note l'heure d'arrivée à chacun.
 * Les arrêts livrés ou absents gardent leur place en tête ; pendant la tournée, le calcul repart du dernier d'entre eux.
 */
export async function optimiser(_: Retour | null, form: FormData): Promise<Retour> {
  const id = String(form.get("id") ?? "");
  if (!FORMAT_ID.test(id)) return { ok: false, message: "Tournée introuvable. Rechargez la page." };
  const { supabase, entrepriseId } = await entrepriseDuDirigeant();
  if (!entrepriseId) return { ok: false, message: REFUS };

  const [{ data: tournee }, { data: liste }] = await Promise.all([
    supabase.from("tournees").select("jour, heure_depart, minutes_par_colis, depart_lat, depart_lon, arrivee_mode, arrivee_lat, arrivee_lon").eq("id", id)
      .maybeSingle<{ jour: string; heure_depart: string; minutes_par_colis: number; depart_lat: number; depart_lon: number; arrivee_mode: ModeArrivee; arrivee_lat: number | null; arrivee_lon: number | null }>(),
    supabase.from("arrets").select("id, lat, lon, colis, avant, livre_le, absent_le").eq("tournee_id", id).order("ordre")
      .returns<{ id: string; lat: number | null; lon: number | null; colis: number; avant: string | null; livre_le: string | null; absent_le: string | null }[]>(),
  ]);
  if (!tournee) return { ok: false, message: "Tournée introuvable. Rechargez la page." };
  const tous = liste ?? [];
  const marques = tous.filter((a) => etatLivraison(a) !== "a_livrer"), restants = tous.filter((a) => etatLivraison(a) === "a_livrer");
  if (marques.length && !restants.length) return { ok: false, message: "Tous les arrêts sont livrés ou absents : rien à recalculer." };
  type Place = (typeof tous)[number] & { lat: number; lon: number };
  const places = restants.filter((a): a is Place => a.lat !== null && a.lon !== null);
  if (places.length < (marques.length ? 1 : 2)) {
    return { ok: false, message: marques.length ? "Aucun arrêt restant n'a d'adresse reconnue." : "Il faut au moins deux adresses reconnues pour calculer un ordre de passage." };
  }
  const depuis = reprise(tournee, marques, new Date());

  const envoi = await ordreDePassage(requeteOptimisation(tournee, places, depuis));
  if ("erreur" in envoi) return { ok: false, message: envoi.erreur };
  const resultat = lireOptimisation(envoi.reponse, places.length);
  if ("erreur" in resultat) return { ok: false, message: resultat.erreur };

  // Les arrêts marqués restent en tête (leur heure ne change pas), puis les arrêts visités prennent leur rang et leur heure ;
  // les autres (sans position, ou écartés par le calcul) passent à la fin.
  const visites = new Set(resultat.passages.map((p) => places[p.index].id));
  const reste = restants.filter((a) => !visites.has(a.id)), k = marques.length, n = k + resultat.passages.length;
  const majs = [
    ...marques.map((a, i) => supabase.from("arrets").update({ ordre: i + 1 }).eq("id", a.id)),
    ...resultat.passages.map((p, i) => supabase.from("arrets").update({ ordre: k + i + 1, arrivee: p.arrivee }).eq("id", places[p.index].id)),
    ...reste.map((a, i) => supabase.from("arrets").update({ ordre: n + i + 1, arrivee: null }).eq("id", a.id)),
  ];
  const echecs = (await Promise.all(majs)).filter((r) => r.error).length;
  if (echecs) return { ok: false, message: "L'ordre a été calculé mais n'a pas pu être enregistré en entier. Relancez le calcul." };
  await supabase.from("tournees").update({ optimisee_le: new Date().toISOString(), km: resultat.km, duree_minutes: resultat.minutes, fin: resultat.fin }).eq("id", id);
  refresh();
  const pour = marques.length
    ? "Ordre recalculé pour " + (resultat.passages.length > 1 ? "les " + resultat.passages.length + " arrêts restants" : "le dernier arrêt") + (depuis ? ", à partir du dernier arrêt marqué" : "") + " ; distance, durée et fin ne comptent que ce qui reste"
    : "Ordre de passage calculé pour " + resultat.passages.length + " arrêts";
  return { ok: true, message: pour + (reste.length ? ", " + reste.length + (reste.length > 1 ? " laissés" : " laissé") + " à la fin." : ".") };
}
