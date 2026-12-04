import type { Saisie } from "@/moteur";
import { COUTS, type DefChamp } from "@/lib/profil";
import { estDate, joursAvant } from "@/lib/echeances";

/** Les coûts qui dépendent du véhicule ; les autres (salaire, gazole, frais généraux) restent ceux de l'entreprise. */
export const CLES_COUTS_VEHICULE = ["conso", "vehicule", "assurance", "entretien"] as const;
export type CleCout = (typeof CLES_COUTS_VEHICULE)[number];
export const COUTS_VEHICULE: DefChamp[] = COUTS.filter((d) => (CLES_COUTS_VEHICULE as readonly string[]).includes(d[0]));

export const ECHEANCES = [
  ["controle_technique_le", "Contrôle technique"],
  ["assurance_le", "Assurance"],
  ["pneus_le", "Pneus"],
  ["antipollution_le", "Antipollution"],
] as const;
export type CleEcheance = (typeof ECHEANCES)[number][0];

/** Une échéance à moins de 30 jours passe à l'orange et compte dans les rappels. */
export const ALERTE_ECHEANCE = 30;
/** La vidange passe à l'orange 1 000 km avant le kilométrage prévu. */
export const ALERTE_VIDANGE_KM = 1000;
const KM_MAX = 2_000_000;

/** Ce que le dirigeant saisit sur la fiche. `vidange_km` : prochaine vidange, au compteur. */
export type Vehicule = { nom: string; immatriculation: string | null; vidange_km: number | null } & Record<CleCout, number | null> & Record<CleEcheance, string | null>;
/** Le compteur (`km`) ne se saisit pas ici : la base le tient à jour d'après le carnet de bord. */
export type VehiculeLu = Vehicule & { km: number | null };

export const COLONNES_VEHICULE = ["nom", "immatriculation", "vidange_km", "km", ...CLES_COUTS_VEHICULE, ...ECHEANCES.map((e) => e[0])].join(", ");

/** Kilomètres entiers, espaces acceptées (« 120 000 »). Vide : null. */
export function lireKm(brut: string): number | null | undefined {
  const t = brut.replace(/\s/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= KM_MAX ? n : undefined;
}

/** Kilomètres restant avant la prochaine vidange (négatif si elle est dépassée), ou null si l'un des deux manque. */
export const kmAvantVidange = (v: { km?: number | null; vidange_km?: number | null }) =>
  v.km != null && v.vidange_km != null ? v.vidange_km - v.km : null;

/** Fiche reçue d'un formulaire : tout est relu. Un coût ou une date laissés vides valent « non renseigné ». */
export function lireVehicule(lire: (cle: string) => string): { fiche: Vehicule } | { erreur: string } {
  const nom = lire("nom").trim(), immatriculation = lire("immatriculation").trim().toUpperCase();
  if (nom.length < 1 || nom.length > 100) return { erreur: "Donnez un nom au véhicule (100 caractères au plus)." };
  if (immatriculation.length > 20) return { erreur: "L'immatriculation dépasse 20 caractères." };
  const vidange = lireKm(lire("vidange_km"));
  if (vidange === undefined) return { erreur: "La prochaine vidange est incorrecte. Saisissez un kilométrage, ou laissez vide." };
  const fiche = { nom, immatriculation: immatriculation || null, vidange_km: vidange } as Vehicule;
  for (const cle of CLES_COUTS_VEHICULE) {
    const brut = lire(cle).trim().replace(",", "."), n = Number(brut);
    if (brut !== "" && (!Number.isFinite(n) || n < 0 || n > 1_000_000)) return { erreur: "Un coût est incorrect. Saisissez un nombre positif, ou laissez vide." };
    fiche[cle] = brut === "" ? null : n;
  }
  for (const [cle, libelle] of ECHEANCES) {
    const brut = lire(cle).trim();
    if (brut !== "" && !estDate(brut)) return { erreur: "La date « " + libelle + " » n'est pas valide." };
    fiche[cle] = brut || null;
  }
  return { fiche };
}

/** Les coûts renseignés sur le véhicule, à poser par-dessus ceux de l'entreprise. */
export function coutsDuVehicule(v: Partial<Record<CleCout, number | null>>): Partial<Saisie> {
  const o: Partial<Saisie> = {};
  for (const cle of CLES_COUTS_VEHICULE) { const n = v[cle]; if (typeof n === "number") o[cle] = n; }
  return o;
}

/** Nombre d'échéances dépassées ou à moins de 30 jours (vidange : à moins de 1 000 km), tous véhicules confondus. */
export function echeancesProches(vehicules: (Partial<Record<CleEcheance, string | null>> & { km?: number | null; vidange_km?: number | null })[], aujourdhui: string) {
  let n = 0;
  for (const v of vehicules) {
    for (const [cle] of ECHEANCES) { const d = v[cle]; if (d && joursAvant(d, aujourdhui) <= ALERTE_ECHEANCE) n++; }
    const reste = kmAvantVidange(v);
    if (reste !== null && reste <= ALERTE_VIDANGE_KM) n++;
  }
  return n;
}

/** Carnet de bord : relevés du compteur et interventions. */
export const TYPES_CARNET = [
  ["releve", "Relevé du compteur"],
  ["vidange", "Vidange"],
  ["pneus", "Pneus"],
  ["reparation", "Réparation"],
  ["carrosserie", "Carrosserie ou vitrage"],
  ["controle_technique", "Contrôle technique"],
  ["antipollution", "Antipollution"],
  ["autre", "Autre"],
] as const;
export type TypeCarnet = (typeof TYPES_CARNET)[number][0];
export type EntreeCarnet = { le: string; type: TypeCarnet; km: number | null; cout: number | null; note: string | null };
export const libelleCarnet = (type: string) => TYPES_CARNET.find((t) => t[0] === type)?.[1] ?? type;

/** Ligne de carnet reçue d'un formulaire. Pas de date future ; un relevé du compteur demande un kilométrage. */
export function lireEntreeCarnet(lire: (cle: string) => string, aujourdhui: string): { fiche: EntreeCarnet } | { erreur: string } {
  const type = TYPES_CARNET.find((t) => t[0] === lire("type"))?.[0];
  if (!type) return { erreur: "Choisissez ce que vous notez dans le carnet." };
  const le = lire("le").trim();
  if (!estDate(le)) return { erreur: "La date n'est pas valide." };
  if (le > aujourdhui) return { erreur: "La date ne peut pas être dans le futur." };
  const km = lireKm(lire("km"));
  if (km === undefined) return { erreur: "Le kilométrage est incorrect. Saisissez un nombre entier de kilomètres." };
  if (type === "releve" && km === null) return { erreur: "Indiquez le kilométrage du compteur." };
  const brut = lire("cout").trim().replace(",", "."), cout = Number(brut);
  if (brut !== "" && (!Number.isFinite(cout) || cout < 0 || cout > 1_000_000)) return { erreur: "Le coût est incorrect. Saisissez un montant positif, ou laissez vide." };
  const note = lire("note").trim();
  if (note.length > 1000) return { erreur: "Le commentaire dépasse 1 000 caractères." };
  return { fiche: { le, type, km, cout: brut === "" ? null : cout, note: note || null } };
}
