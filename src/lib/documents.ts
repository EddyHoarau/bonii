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

/** Fichier annoncé par le navigateur (nom, taille, type) : tout est relu, le nom est nettoyé.
 *  Le stockage revérifie la taille et le type au dépôt (limites du bucket « documents »). */
export function lireDocument(v: unknown): { nom: string } | { erreur: string } {
  const f = (v ?? {}) as { name?: unknown; size?: unknown; type?: unknown };
  if (typeof f.name !== "string" || typeof f.size !== "number" || typeof f.type !== "string" || f.size <= 0) return { erreur: "Choisissez un fichier." };
  if (f.size > TAILLE_MAX_DOCUMENT) return { erreur: "Le fichier dépasse 5 Mo. Envoyez une photo ou un PDF plus léger." };
  if (!TYPES_DOCUMENT.includes(f.type)) return { erreur: "Seuls les PDF et les images (JPEG, PNG, WebP) sont acceptés." };
  return { nom: nomSur(f.name) };
}
