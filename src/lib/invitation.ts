// E-mail d'invitation d'un chauffeur : ce qui se calcule et se relit sans réseau.
import { echapper } from "./rappels";

/** Nom affiché de l'expéditeur, tiré d'un nom saisi par un client : sans guillemets, chevrons, barres ni retours à la ligne. */
export const nomExpediteur = (nom: string) => nom.replace(/["<>\\\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** « Nom via Bonii <adresse> », sur l'adresse de EMAIL_EXPEDITEUR (« Bonii <rappels@domaine> » ou « rappels@domaine »). */
export function expediteur(defaut: string, auNomDe?: string) {
  const nom = auNomDe && nomExpediteur(auNomDe);
  if (!nom) return defaut;
  const adresse = defaut.match(/<([^>]+)>/)?.[1] ?? defaut.trim();
  return '"' + nom + ' via Bonii" <' + adresse + ">";
}

/** L'e-mail qui porte le lien d'accès d'un chauffeur (lien à usage unique, 24 h). */
export function invitationChauffeur({ nom, entreprise, lien }: { nom: string; entreprise: string; lien: string }) {
  const sujet = "Votre accès chauffeur à Bonii, de la part de " + nomExpediteur(entreprise);
  const lignes = [
    "Bonjour" + (nom ? " " + nom : "") + ",",
    "",
    entreprise + " vous a ajouté comme chauffeur sur Bonii : vous y trouverez vos tournées, vos messages et vos notes de frais.",
    "",
    "Ouvrez votre accès avec ce lien (il ne sert qu'une fois et expire dans 24 h), puis choisissez votre mot de passe :",
    lien,
    "",
    "Conseil : ouvrez-le sur votre téléphone, puis ajoutez Bonii à l'écran d'accueil (menu du navigateur, « Ajouter à l'écran d'accueil »).",
    "",
    "Lien expiré ? Demandez-en un nouveau à votre dirigeant, en répondant à cet e-mail.",
    "Si vous n'attendiez pas cet e-mail, ignorez-le : rien ne se passera.",
  ];
  const html = `<!doctype html><html lang="fr"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d1638;max-width:600px;margin:0 auto;padding:16px">
<p>Bonjour${nom ? " " + echapper(nom) : ""},</p>
<p>${echapper(entreprise)} vous a ajouté comme chauffeur sur Bonii : vous y trouverez vos tournées, vos messages et vos notes de frais.</p>
<p style="margin:24px 0"><a href="${echapper(lien)}" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#4b3fb5;color:#fff;text-decoration:none;font-weight:bold">Ouvrir mon accès</a></p>
<p>Ce lien ne sert qu'une fois et expire dans 24 h. Vous choisirez ensuite votre mot de passe.</p>
<p>Conseil : ouvrez-le sur votre téléphone, puis ajoutez Bonii à l'écran d'accueil (menu du navigateur, « Ajouter à l'écran d'accueil »).</p>
<p style="font-size:12px;color:#6b6585;border-top:1px solid #e4e1ef;padding-top:12px;margin-top:24px">Lien expiré ? Demandez-en un nouveau à votre dirigeant, en répondant à cet e-mail.<br>Si vous n'attendiez pas cet e-mail, ignorez-le : rien ne se passera.</p>
</body></html>`;
  return { sujet, texte: lignes.join("\n"), html };
}
