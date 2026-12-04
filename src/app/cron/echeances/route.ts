import { aujourdhuiParis } from "@/lib/echeances";
import { envoyerEmails, type Email } from "@/lib/email";
import { alertesEcheances } from "@/lib/notifications";
import { envoyerAlerte } from "@/lib/push";
import { lienDesabonnement, rappelDuMatin, relancesDuMatin } from "@/lib/rappels";
import { clientAdmin } from "@/lib/supabase/admin";
import { ECHEANCES } from "@/lib/vehicules";

type Ligne = Parameters<typeof alertesEcheances>[0][number] & { entreprise_id: string };
type Relance = Parameters<typeof relancesDuMatin>[0][number] & { entreprise_id: string };
type Membre = { entreprise_id: string; user_id: string };

/** Chaque matin (vercel.json) : les dirigeants sont prévenus des échéances de leurs véhicules (téléphone et e-mail)
 *  et des relances du jour (e-mail). Vercel présente CRON_SECRET, une clé que lui seul connaît ; sans elle, rien ne part.
 *  ?entreprise=<id> limite l'envoi à une entreprise (essais). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) return new Response("Accès refusé", { status: 401 });

  const url = new URL(request.url), seule = url.searchParams.get("entreprise");
  const aujourdhui = aujourdhuiParis(), admin = clientAdmin();
  const une = seule ? { entreprise_id: seule } : {};
  // shortcut: tout en une fois, à découper par entreprise au-delà de quelques milliers de véhicules ou de relances.
  const [v, d, r, sans, e] = await Promise.all([
    admin.from("vehicules").select(["entreprise_id", "nom", "km", "vidange_km", ...ECHEANCES.map((x) => x[0])].join(", ")).match(une).returns<Ligne[]>(),
    admin.from("membres").select("entreprise_id, user_id").eq("role", "dirigeant").match(une).returns<Membre[]>(),
    admin.from("relances").select("entreprise_id, donneur_ordre_id, prevue_le, objet").is("faite_le", null).lte("prevue_le", aujourdhui).match(une).returns<Relance[]>(),
    admin.from("desabonnements_email").select("entreprise_id, user_id").returns<Membre[]>(),
    admin.from("entreprises").select("id, nom").returns<{ id: string; nom: string }[]>(),
  ]);
  if (v.error || d.error) return new Response("Lecture impossible", { status: 500 });

  const vehicules = Map.groupBy(v.data ?? [], (x) => x.entreprise_id);
  const dirigeants = Map.groupBy(d.data ?? [], (x) => x.entreprise_id);
  let alertes = 0, telephones = 0;
  const lignesVehicules = new Map<string, string[]>();
  for (const [entrepriseId, liste] of vehicules) {
    const lignes = alertesEcheances(liste, aujourdhui);
    const destinataires = (dirigeants.get(entrepriseId) ?? []).map((x) => x.user_id);
    if (!lignes.length || !destinataires.length) continue;
    lignesVehicules.set(entrepriseId, lignes);
    alertes++;
    telephones += await envoyerAlerte(entrepriseId, destinataires, {
      titre: lignes.length > 1 ? "Échéances de vos véhicules" : "Échéance d'un véhicule",
      texte: lignes.join(" "),
      lien: "/vehicules",
    });
  }

  // E-mails : une erreur ici n'empêche pas les notifications, déjà parties.
  let emails = 0, erreurEmails: string | undefined;
  try {
    if (r.error || sans.error || e.error) throw new Error("Lecture impossible des relances, désabonnements ou entreprises");
    emails = await rappelsParEmail({ aujourdhui, lignesVehicules, dirigeants, relances: r.data ?? [], sans: sans.data ?? [], entreprises: e.data ?? [], url, secret, admin });
  } catch (err) {
    erreurEmails = err instanceof Error ? err.message : String(err);
    console.error("Rappels par e-mail :", erreurEmails);
  }
  return Response.json({ jour: aujourdhui, entreprises: alertes, telephones, emails, ...(erreurEmails && { erreurEmails }) });
}

async function rappelsParEmail(p: {
  aujourdhui: string; lignesVehicules: Map<string, string[]>; dirigeants: Map<string, Membre[]>; relances: Relance[];
  sans: Membre[]; entreprises: { id: string; nom: string }[]; url: URL; secret: string; admin: ReturnType<typeof clientAdmin>;
}): Promise<number> {
  const { aujourdhui, admin } = p;
  const ids = [...new Set(p.relances.map((x) => x.donneur_ordre_id))];
  const { data: donneurs, error } = ids.length ? await admin.from("donneurs_ordre").select("id, nom").in("id", ids) : { data: [], error: null };
  if (error) throw new Error("Lecture impossible des donneurs d'ordre");
  const noms = new Map((donneurs ?? []).map((x) => [x.id as string, x.nom as string]));
  const relances = Map.groupBy(p.relances, (x) => x.entreprise_id);
  const desabonnes = new Set(p.sans.map((x) => x.entreprise_id + ":" + x.user_id));
  const nomEntreprise = new Map(p.entreprises.map((x) => [x.id, x.nom]));
  // L'adresse du site : celle de production sur Vercel (le lien doit survivre au déploiement), sinon celle de l'appel.
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : p.url.origin;

  const aPrevenir: { entrepriseId: string; userId: string; lignesRelances: ReturnType<typeof relancesDuMatin>; lignesVehicules: string[] }[] = [];
  for (const [entrepriseId, membres] of p.dirigeants) {
    const lignesRelances = relancesDuMatin(relances.get(entrepriseId) ?? [], noms, aujourdhui);
    const lignesVehicules = p.lignesVehicules.get(entrepriseId) ?? [];
    if (!lignesRelances.length && !lignesVehicules.length) continue;
    for (const m of membres) if (!desabonnes.has(entrepriseId + ":" + m.user_id)) aPrevenir.push({ entrepriseId, userId: m.user_id, lignesRelances, lignesVehicules });
  }
  if (!aPrevenir.length) return 0;

  // shortcut: les 1 000 premiers comptes, comme compteExistant ; à remplacer par une fonction SQL au-delà.
  const { data: comptes, error: errComptes } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (errComptes) throw new Error("Lecture impossible des comptes");
  const adresses = new Map(comptes.users.map((u) => [u.id, u.email]));

  const emails: Email[] = aPrevenir.flatMap((x) => {
    const a = adresses.get(x.userId);
    // Les comptes d'essai (.invalid) n'ont pas de boîte : Resend refuserait tout le lot.
    if (!a || a.endsWith(".invalid")) return [];
    const desabonnement = lienDesabonnement(site, x.entrepriseId, x.userId, p.secret);
    const m = rappelDuMatin({ entreprise: nomEntreprise.get(x.entrepriseId) ?? "votre entreprise", aujourdhui, relances: x.lignesRelances, vehicules: x.lignesVehicules, site, desabonnement });
    return m ? [{ ...m, a, desabonnement }] : [];
  });
  return emails.length ? envoyerEmails(emails, ["rappels", p.url.host, aujourdhui, p.url.searchParams.get("entreprise")].filter(Boolean).join("-")) : 0;
}
