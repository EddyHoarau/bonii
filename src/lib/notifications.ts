// Notifications sur les téléphones (migration 0017) : ce qui se relit et se calcule sans réseau.
import { delai, joursAvant } from "./echeances";
import { nf0 } from "./format";
import { ALERTE_VIDANGE_KM, ECHEANCES, kmAvantVidange, type CleEcheance } from "./vehicules";

/** Texte d'une notification : court, sur une ligne (l'écran verrouillé n'en montre pas plus). */
export const court = (texte: string, max = 180) => {
  const t = texte.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};

/** Abonnement envoyé par le navigateur (PushSubscription.toJSON()), relu avant d'aller en base. */
export function lireAbonnement(v: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const a = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = a?.endpoint, p256dh = a?.keys?.p256dh, auth = a?.keys?.auth;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (!endpoint.startsWith("https://") || endpoint.length > 1000 || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

/** Jours avant l'échéance où le dirigeant est prévenu, le matin. */
export const RAPPELS_JOURS = [30, 7, 1, 0];

type VehiculeSuivi = { nom: string; km: number | null; vidange_km: number | null } & Partial<Record<CleEcheance, string | null>>;

/** Lignes de l'alerte du matin : échéances à J-30, J-7, J-1 et le jour même ; le lundi, en plus,
 *  ce qui est en retard et la vidange à moins de 1 000 km (rappel de la semaine, sans répéter chaque jour). */
export function alertesEcheances(vehicules: VehiculeSuivi[], aujourdhui: string): string[] {
  const lundi = new Date(aujourdhui + "T12:00:00Z").getUTCDay() === 1;
  return vehicules.flatMap((v) => {
    const points: string[] = [];
    for (const [cle, libelle] of ECHEANCES) {
      const d = v[cle];
      if (!d) continue;
      const j = joursAvant(d, aujourdhui);
      if (RAPPELS_JOURS.includes(j) || (lundi && j < 0)) points.push(libelle.toLowerCase() + " " + delai(j));
    }
    const km = kmAvantVidange(v);
    if (lundi && km !== null && km <= ALERTE_VIDANGE_KM) points.push(km >= 0 ? "vidange dans " + nf0(km) + " km" : "vidange dépassée de " + nf0(-km) + " km");
    return points.length ? [v.nom + " : " + points.join(", ") + "."] : [];
  });
}
