import { lireDesabonnement, type Sorte } from "@/lib/rappels";
import { clientAdmin } from "@/lib/supabase/admin";

// Lien « Ne plus recevoir » des e-mails, sans connexion : la signature du lien suffit.
// GET affiche un bouton (les antivirus des messageries ouvrent les liens : ouvrir ne doit rien changer).
// POST désabonne : le bouton de la page, ou « Se désabonner » de Gmail et Outlook (RFC 8058).

const TEXTES: Record<Sorte, { titre: string; quoi: string; fait: string }> = {
  rappels: {
    titre: "Rappel du matin",
    quoi: "Vous recevez chaque matin un e-mail avec vos relances et les échéances de vos véhicules, quand il y en a.",
    fait: "Vous ne recevrez plus le rappel du matin par e-mail.",
  },
  messages: {
    titre: "Messages des chauffeurs",
    quoi: "Vous recevez un e-mail quand un chauffeur vous écrit après 30 minutes sans échange.",
    fait: "Vous ne recevrez plus d'e-mail pour les messages des chauffeurs. Les notifications sur le téléphone continuent.",
  },
};

const page = (titre: string, texte: string, bouton = false, statut = 200) => new Response(
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titre} · Bonii</title></head>
<body style="font-family:system-ui,Arial,sans-serif;color:#1d1638;max-width:520px;margin:15vh auto;padding:0 20px;line-height:1.5">
<h1 style="font-size:22px">${titre}</h1><p>${texte}</p>
${bouton ? `<form method="post"><button type="submit" style="font:inherit;padding:10px 18px;border-radius:10px;border:0;background:#4b3fb5;color:#fff;cursor:pointer">Ne plus recevoir ces e-mails</button></form>` : ""}
</body></html>`,
  { status: statut, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
);

const INVALIDE = () => page("Lien invalide", "Ce lien de désabonnement est incomplet ou a été modifié. Vous pouvez arrêter ces e-mails depuis « Mes coûts » dans Bonii.", false, 400);

export async function GET(request: Request) {
  const lu = lireDesabonnement(new URL(request.url).searchParams, process.env.CRON_SECRET ?? "");
  if (!lu) return INVALIDE();
  return page(TEXTES[lu.sorte].titre, TEXTES[lu.sorte].quoi, true);
}

export async function POST(request: Request) {
  const lu = lireDesabonnement(new URL(request.url).searchParams, process.env.CRON_SECRET ?? "");
  if (!lu) return INVALIDE();
  const { error } = await clientAdmin().from("desabonnements_email")
    .upsert({ entreprise_id: lu.entreprise, user_id: lu.user, sorte: lu.sorte }, { onConflict: "entreprise_id,user_id,sorte", ignoreDuplicates: true });
  // 23503 : la personne a quitté l'entreprise, elle ne reçoit déjà plus rien.
  if (error && error.code !== "23503") return page("Désabonnement impossible", "Réessayez dans un instant.", true, 500);
  return page("C'est fait", TEXTES[lu.sorte].fait + " Pour réactiver : « Mes coûts » dans Bonii.");
}
