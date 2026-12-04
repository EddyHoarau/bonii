// E-mails de Bonii (migrations 0018 et 0019), rappel du matin et alertes de messages : ce qui se calcule et se relit sans réseau.
import { createHmac, timingSafeEqual } from "node:crypto";
import { dateFr, delai, joursAvant } from "./echeances";

type RelanceDue = { donneur_ordre_id: string; prevue_le: string; objet: string };
export type LigneRelance = { donneurId: string; texte: string };

/** Relances à rappeler : celles du jour ; le lundi, en plus, celles en retard (comme les véhicules). */
export function relancesDuMatin(relances: RelanceDue[], noms: Map<string, string>, aujourdhui: string): LigneRelance[] {
  const lundi = new Date(aujourdhui + "T12:00:00Z").getUTCDay() === 1;
  return relances
    .map((r) => ({ r, j: joursAvant(r.prevue_le, aujourdhui) }))
    .filter(({ j }) => j === 0 || (lundi && j < 0))
    .sort((a, b) => a.j - b.j)
    .map(({ r, j }) => ({ donneurId: r.donneur_ordre_id, texte: (noms.get(r.donneur_ordre_id) ?? "Contact") + " : " + r.objet + " (" + delai(j) + ")" }));
}

export const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

export type Rappel = { sujet: string; texte: string; html: string };

/** L'e-mail d'un dirigeant, ou null s'il n'y a rien à faire (aucun e-mail ne part pour rien). */
export function rappelDuMatin(p: {
  entreprise: string; aujourdhui: string; relances: LigneRelance[]; vehicules: string[]; site: string; desabonnement: string;
}): Rappel | null {
  const { relances, vehicules, site } = p;
  if (!relances.length && !vehicules.length) return null;
  const quoi = [
    relances.length && relances.length + (relances.length > 1 ? " relances" : " relance"),
    vehicules.length && vehicules.length + (vehicules.length > 1 ? " véhicules à surveiller" : " véhicule à surveiller"),
  ].filter(Boolean).join(" et ");
  const sujet = "Bonii : " + quoi + " (" + dateFr(p.aujourdhui) + ")";
  const pied = "Vous recevez ce rappel en tant que dirigeant de " + p.entreprise + " sur Bonii.";

  const texte = [
    "Bonjour,", "",
    ...(relances.length ? ["Relances à faire", ...relances.map((l) => "- " + l.texte), "Votre carnet : " + site + "/carnet", ""] : []),
    ...(vehicules.length ? ["Véhicules", ...vehicules.map((l) => "- " + l), "Vos véhicules : " + site + "/vehicules", ""] : []),
    "--", pied, "Ne plus recevoir ce rappel : " + p.desabonnement,
  ].join("\n");

  const lien = (href: string, t: string) => `<a href="${echapper(href)}" style="color:#4b3fb5">${echapper(t)}</a>`;
  const liste = (items: string[]) => `<ul style="padding-left:20px;margin:8px 0 12px">${items.map((i) => `<li style="margin:4px 0">${i}</li>`).join("")}</ul>`;
  const titre = (t: string) => `<h2 style="font-size:16px;margin:20px 0 4px">${t}</h2>`;
  const html = `<!doctype html><html lang="fr"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d1638;max-width:600px;margin:0 auto;padding:16px">
<p>Bonjour,</p>
${relances.length ? titre("Relances à faire") + liste(relances.map((l) => {
    const [nom, ...reste] = l.texte.split(" : ");
    return lien(site + "/carnet/fiche?id=" + l.donneurId, nom) + echapper(" : " + reste.join(" : "));
  })) : ""}
${vehicules.length ? titre("Véhicules") + liste(vehicules.map(echapper)) + `<p>${lien(site + "/vehicules", "Voir vos véhicules")}</p>` : ""}
<p style="font-size:12px;color:#6b6585;border-top:1px solid #e4e1ef;padding-top:12px;margin-top:24px">${echapper(pied)}<br>${lien(p.desabonnement, "Ne plus recevoir ce rappel")}</p>
</body></html>`;
  return { sujet, texte, html };
}

/** Adresse du site pour les liens des e-mails : celle de production sur Vercel (un lien doit survivre au
 *  déploiement suivant), sinon celle de la requête (essais en local). */
export const adresseSite = (repli: string) =>
  process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : repli;

/** Ce dont on se désabonne : le rappel du matin, ou les alertes de messages des chauffeurs. */
export type Sorte = "rappels" | "messages";
export const estSorte = (v: unknown): v is Sorte => v === "rappels" || v === "messages";

// Lien « Se désabonner » : signé, pour que personne ne désabonne quelqu'un d'autre en changeant l'adresse.
// Les liens du rappel du matin gardent leur forme d'origine : ceux déjà envoyés restent valables.
const signature = (entreprise: string, user: string, cle: string, sorte: Sorte) =>
  createHmac("sha256", cle).update("desabonnement-email:" + (sorte === "rappels" ? "" : sorte + ":") + entreprise + ":" + user).digest("base64url");

export const lienDesabonnement = (site: string, entreprise: string, user: string, cle: string, sorte: Sorte = "rappels") =>
  site + "/desabonnement?e=" + entreprise + "&u=" + user + (sorte === "rappels" ? "" : "&t=" + sorte) + "&s=" + signature(entreprise, user, cle, sorte);

const FORMAT_ID = /^[0-9a-f-]{36}$/i;

/** Paramètres d'un lien de désabonnement, s'il est authentique ; null sinon. */
export function lireDesabonnement(p: URLSearchParams, cle: string): { entreprise: string; user: string; sorte: Sorte } | null {
  const entreprise = p.get("e") ?? "", user = p.get("u") ?? "", sorte = p.get("t") ?? "rappels", s = Buffer.from(p.get("s") ?? "");
  if (!cle || !FORMAT_ID.test(entreprise) || !FORMAT_ID.test(user) || !estSorte(sorte)) return null;
  const attendu = Buffer.from(signature(entreprise, user, cle, sorte));
  return s.length === attendu.length && timingSafeEqual(s, attendu) ? { entreprise, user, sorte } : null;
}

/** Silence après lequel un message de chauffeur vaut un e-mail : un échange rapide n'en envoie qu'un. */
export const SILENCE_MINUTES = 30;

/** Vrai si le message précédent de la conversation (ou son absence) laisse passer un e-mail. */
export const apresSilence = (precedent: string | null, maintenant: number) =>
  precedent === null || maintenant - Date.parse(precedent) >= SILENCE_MINUTES * 60_000;

/** E-mail « un chauffeur vous a écrit ». On ne répond pas par e-mail : la conversation reste dans Bonii. */
export function emailMessage({ chauffeur, entreprise, texte, lien, desabonnement }: {
  chauffeur: string; entreprise: string; texte: string; lien: string; desabonnement: string;
}): Rappel {
  const sujet = "Bonii : message de " + chauffeur.replace(/[\r\n]+/g, " ");
  const pied = "Vous recevez cet e-mail en tant que dirigeant de " + entreprise + " sur Bonii, au premier message après "
    + SILENCE_MINUTES + " minutes sans échange.";
  const texteMail = [
    chauffeur + " vous a écrit :", "", texte, "",
    "Ouvrir la conversation : " + lien,
    "Pour répondre, passez par Bonii : une réponse à cet e-mail n'arrive pas.", "",
    "--", pied, "Ne plus recevoir ces e-mails : " + desabonnement,
  ].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d1638;max-width:600px;margin:0 auto;padding:16px">
<p>${echapper(chauffeur)} vous a écrit :</p>
<blockquote style="margin:12px 0;padding:10px 14px;border-left:3px solid #4b3fb5;background:#f4f2fb;white-space:pre-wrap">${echapper(texte)}</blockquote>
<p style="margin:20px 0"><a href="${echapper(lien)}" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#4b3fb5;color:#fff;text-decoration:none;font-weight:bold">Ouvrir la conversation</a></p>
<p>Pour répondre, passez par Bonii : une réponse à cet e-mail n'arrive pas.</p>
<p style="font-size:12px;color:#6b6585;border-top:1px solid #e4e1ef;padding-top:12px;margin-top:24px">${echapper(pied)}<br><a href="${echapper(desabonnement)}" style="color:#4b3fb5">Ne plus recevoir ces e-mails</a></p>
</body></html>`;
  return { sujet, texte: texteMail, html };
}
