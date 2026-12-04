// Documents des véhicules (licence, carte grise, assurance…), rangés dans le stockage privé « documents »
// sous « <entreprise>/vehicules/<véhicule>/<numéro d'envoi>_<nom> ». Les règles RLS lisent l'entreprise dans le chemin.

export const TAILLE_MAX_DOCUMENT = 5 * 1024 * 1024;
export const TYPES_DOCUMENT = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export const dossierDocuments = (entrepriseId: string, vehiculeId: string) => entrepriseId + "/vehicules/" + vehiculeId;
export const cheminDocument = (entrepriseId: string, vehiculeId: string, nom: string) => dossierDocuments(entrepriseId, vehiculeId) + "/" + nom;

/** Nom affiché : sans le numéro d'envoi placé devant (36 caractères et un « _ »). */
export const nomDeFichier = (nom: string) => (/^[0-9a-f-]{36}_/i.test(nom) ? nom.slice(37) : nom);

/** Nom sûr pour le stockage : sans accents ni caractères spéciaux, 80 caractères au plus, extension gardée. */
export function nomSur(nom: string) {
  const propre = nom.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "");
  return propre.slice(-80) || "document";
}

/** Fichier reçu d'un formulaire : tout est relu (taille, type), le nom est nettoyé. */
export function lireDocument(v: unknown): { fichier: File; nom: string } | { erreur: string } {
  if (!(v instanceof File) || v.size === 0) return { erreur: "Choisissez un fichier." };
  if (v.size > TAILLE_MAX_DOCUMENT) return { erreur: "Le fichier dépasse 5 Mo. Envoyez une photo ou un PDF plus léger." };
  if (!TYPES_DOCUMENT.includes(v.type)) return { erreur: "Seuls les PDF et les images (JPEG, PNG, WebP) sont acceptés." };
  return { fichier: v, nom: nomSur(v.name) };
}
