// Prix du gazole des stations, d'après les données publiques du ministère de l'Économie (prix-carburants.gouv.fr).
// Ce fichier ne fait que lire et calculer ; l'appel au service est dans services.ts.
import { joursAvant } from "./echeances";

export type Station = { id: string; adresse: string; ville: string; prix: number; maj: string; auto: boolean; lat: number; lon: number };
type Point = { lat: number; lon: number };

/** Stations retenues autour d'une tournée, prix plus anciens écartés. */
export const RAYON_KM = 2, NB_STATIONS = 5, AGE_MAX_JOURS = 7;
/** TVA sur le gazole, récupérable en entier pour un véhicule utilitaire. */
export const TVA = 0.2;
export const horsTaxe = (ttc: number) => Math.round((ttc / (1 + TVA)) * 100) / 100;

/** Rectangle de recherche [sud, ouest, nord, est], élargi de `margeKm` et arrondi au centième de degré (environ 1 km)
 *  vers l'extérieur : seul ce rectangle part chez le service public, jamais les adresses. */
export function cadre(points: Point[], margeKm = RAYON_KM): [number, number, number, number] | null {
  const ok = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (!ok.length) return null;
  const dLat = margeKm / 111, latMoy = ok.reduce((s, p) => s + p.lat, 0) / ok.length, dLon = margeKm / (111 * Math.cos((latMoy * Math.PI) / 180));
  const bas = (x: number) => Math.floor(x * 100) / 100, haut = (x: number) => Math.ceil(x * 100) / 100;
  return [
    bas(Math.min(...ok.map((p) => p.lat)) - dLat), bas(Math.min(...ok.map((p) => p.lon)) - dLon),
    haut(Math.max(...ok.map((p) => p.lat)) + dLat), haut(Math.max(...ok.map((p) => p.lon)) + dLon),
  ];
}

/** Stations reçues du service public, relues une à une : ce qui manque ou paraît faux est écarté. */
export function lireStations(brut: unknown): Station[] {
  const lignes = (brut as { results?: unknown[] } | null)?.results;
  if (!Array.isArray(lignes)) return [];
  return lignes.flatMap((l) => {
    const r = l as Record<string, unknown>, geom = r.geom as { lat?: unknown; lon?: unknown } | null;
    const prix = Number(r.gazole_prix), lat = Number(geom?.lat), lon = Number(geom?.lon);
    if (!(prix > 0.5 && prix < 5) || !Number.isFinite(lat) || !Number.isFinite(lon) || typeof r.gazole_maj !== "string") return [];
    return [{
      id: String(r.id), adresse: titre(String(r.adresse ?? "")), ville: titre(String(r.ville ?? "")),
      prix, maj: r.gazole_maj, auto: r.horaires_automate_24_24 === "Oui", lat, lon,
    }];
  });
}

// Les adresses arrivent souvent en capitales : « 5 AVENUE DE LA RESISTANCE » devient « 5 Avenue de la Resistance ».
const PETITS = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "sur", "en", "a", "au", "aux"]);
function titre(t: string) {
  if (t !== t.toUpperCase()) return t.trim();
  return t.toLowerCase().trim().replace(/[\p{L}]+/gu, (m, i: number) => (i > 0 && PETITS.has(m) ? m : m[0].toUpperCase() + m.slice(1)));
}

/** Distance à vol d'oiseau, en km. */
export function distanceKm(a: Point, b: Point) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const recent = (s: Station, aujourdhui: string) => -joursAvant(s.maj.slice(0, 10), aujourdhui) <= AGE_MAX_JOURS;

/** Les stations les moins chères à moins de 2 km du dépôt ou d'un arrêt ; à prix égal, la plus proche. */
export function stationsProches(stations: Station[], points: Point[], aujourdhui: string) {
  return stations
    .filter((s) => recent(s, aujourdhui))
    .map((s) => ({ ...s, km: Math.min(...points.map((p) => distanceKm(p, s))) }))
    .filter((s) => s.km <= RAYON_KM)
    .sort((a, b) => a.prix - b.prix || a.km - b.km)
    .slice(0, NB_STATIONS);
}

/** Prix du jour autour d'un lieu : la médiane des prix récents (une station très chère ou très bon marché ne la tire pas). */
export function prixMedian(stations: Station[], aujourdhui: string): { ttc: number; ht: number; nb: number } | null {
  const prix = stations.filter((s) => recent(s, aujourdhui)).map((s) => s.prix).sort((a, b) => a - b);
  if (!prix.length) return null;
  const m = prix.length >> 1, ttc = prix.length % 2 ? prix[m] : Math.round(((prix[m - 1] + prix[m]) / 2) * 1000) / 1000;
  return { ttc, ht: horsTaxe(ttc), nb: prix.length };
}

/** « 1,974 € » : les stations affichent le prix au millième. */
export const prixLitre = (p: number) => p.toFixed(3).replace(".", ",") + " €";
