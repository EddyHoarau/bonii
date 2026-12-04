// Signalements et contrôles visuels des véhicules, déposés par les chauffeurs (migration 0016).
import { lireKm, type TypeCarnet } from "./vehicules";

export const TYPES_PROBLEME = [
  ["panne", "Panne mécanique"],
  ["dommage", "Dommage"],
  ["carrosserie", "Carrosserie"],
  ["vitrage", "Vitrage"],
] as const;
export const URGENCES = [
  ["attendre", "Peut attendre"],
  ["vite", "À voir vite"],
  ["immobilise", "Véhicule immobilisé"],
] as const;
export const POINTS_CONTROLE = [
  ["carrosserie", "Carrosserie"],
  ["vitrage", "Vitrage"],
  ["interieur", "Intérieur"],
  ["equipements", "Équipements"],
] as const;
export const STATUTS_SIGNALEMENT = { nouveau: "Nouveau", en_cours: "En cours", regle: "Réglé" } as const;

export type TypeSignalement = "controle" | (typeof TYPES_PROBLEME)[number][0];
export type Urgence = (typeof URGENCES)[number][0];
export type PointControle = (typeof POINTS_CONTROLE)[number][0];
export type StatutSignalement = keyof typeof STATUTS_SIGNALEMENT;

/** 4 photos d'1 Mo au plus : l'envoi reste sous la limite de 4,5 Mo de Vercel. */
export const MAX_PHOTOS_SIGNALEMENT = 4;
export const TAILLE_MAX_PHOTO = 1_000_000;

export type Signalement = { type: TypeSignalement; urgence: Urgence | null; km: number | null; note: string | null } & Record<PointControle, boolean | null>;

/** Signalement reçu d'un formulaire : tout est relu. Un contrôle demande « ok » ou « probleme » pour chaque point. */
export function lireSignalement(lire: (cle: string) => string): { fiche: Signalement } | { erreur: string } {
  const type = lire("type"), note = lire("note").trim(), km = lireKm(lire("km"));
  if (km === undefined) return { erreur: "Le kilométrage est incorrect. Saisissez un nombre entier de kilomètres, ou laissez vide." };
  if (note.length > 1000) return { erreur: "Le commentaire dépasse 1 000 caractères." };
  const fiche = { type, urgence: null, km, note: note || null, carrosserie: null, vitrage: null, interieur: null, equipements: null } as Signalement;
  if (type === "controle") {
    for (const [point] of POINTS_CONTROLE) {
      const v = lire(point);
      if (v !== "ok" && v !== "probleme") return { erreur: "Indiquez « OK » ou « Problème » pour chaque point du contrôle." };
      fiche[point] = v === "ok";
    }
    return { fiche };
  }
  if (!TYPES_PROBLEME.some((t) => t[0] === type)) return { erreur: "Choisissez le type de problème." };
  const urgence = lire("urgence");
  if (!URGENCES.some((u) => u[0] === urgence)) return { erreur: "Choisissez l'urgence." };
  fiche.urgence = urgence as Urgence;
  return { fiche };
}

export const libelleSignalement = (type: string) => (type === "controle" ? "Contrôle visuel" : TYPES_PROBLEME.find((t) => t[0] === type)?.[1] ?? type);
export const libelleUrgence = (u: string | null) => URGENCES.find((x) => x[0] === u)?.[1] ?? "";
export const estStatutSignalement = (v: unknown): v is StatutSignalement => typeof v === "string" && v in STATUTS_SIGNALEMENT;

/** « Problème : vitrage, intérieur » ou « Tout est OK ». */
export function resumeControle(s: Record<PointControle, boolean | null>) {
  const ko = POINTS_CONTROLE.filter(([p]) => s[p] === false).map(([, l]) => l.toLowerCase());
  return ko.length ? "Problème : " + ko.join(", ") : "Tout est OK";
}

/** Couleur de la ligne : rouge si immobilisé, orange s'il faut voir vite ou si le contrôle montre un problème. */
export function etatSignalement(s: { statut: string; urgence: string | null; a_traiter: boolean }): "ok" | "warn" | "bad" {
  if (s.statut === "regle" || !s.a_traiter) return "ok";
  return s.urgence === "immobilise" ? "bad" : s.urgence === "attendre" ? "ok" : "warn";
}

const RANG_URGENCE: Record<string, number> = { immobilise: 0, vite: 1, attendre: 2 };
/** Ordre de la liste du dirigeant : à traiter d'abord (nouveaux, puis en cours), le plus urgent en haut, puis le plus récent. */
export function trierSignalements<T extends { statut: string; urgence: string | null; a_traiter: boolean; cree_le: string }>(liste: T[]): T[] {
  const rang = (s: T) => (!s.a_traiter || s.statut === "regle" ? 2 : s.statut === "nouveau" ? 0 : 1);
  // Ce qui est réglé ou sans problème reste dans l'ordre des dates : l'urgence n'y compte plus.
  const urgence = (s: T) => (rang(s) === 2 ? 0 : RANG_URGENCE[s.urgence ?? ""] ?? 3);
  return [...liste].sort((a, b) => rang(a) - rang(b) || urgence(a) - urgence(b) || b.cree_le.localeCompare(a.cree_le));
}

/** Ligne du carnet de bord créée quand le dirigeant règle un signalement. */
export const TYPE_CARNET_POUR: Record<TypeSignalement, TypeCarnet> = {
  panne: "reparation", dommage: "reparation", carrosserie: "carrosserie", vitrage: "carrosserie", controle: "autre",
};

/** Chemin d'une photo dans le stockage : le dossier du membre, que les règles RLS du stockage lui réservent. */
export const cheminPhoto = (entrepriseId: string, userId: string, envoi: string, n: number) => entrepriseId + "/signalements/" + userId + "/" + envoi + "_" + n + ".jpg";
