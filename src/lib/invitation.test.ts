import { describe, expect, it } from "vitest";
import { expediteur, invitationChauffeur, nomExpediteur } from "./invitation";

describe("expediteur", () => {
  it("affiche l'entreprise devant l'adresse de Bonii", () => {
    expect(expediteur("Bonii <rappels@exemple.fr>", "Transports Martin")).toBe('"Transports Martin via Bonii" <rappels@exemple.fr>');
    expect(expediteur("rappels@exemple.fr", "Transports Martin")).toBe('"Transports Martin via Bonii" <rappels@exemple.fr>');
  });
  it("garde l'expéditeur par défaut sans nom", () => {
    expect(expediteur("Bonii <rappels@exemple.fr>")).toBe("Bonii <rappels@exemple.fr>");
    expect(expediteur("Bonii <rappels@exemple.fr>", ' "<>\n ')).toBe("Bonii <rappels@exemple.fr>");
  });
  it("ne laisse passer ni guillemet, ni chevron, ni retour à la ligne", () => {
    const de = expediteur("Bonii <rappels@exemple.fr>", 'X" <pirate@x.fr>\r\nBcc: tous@x.fr \\');
    expect(de).toBe('"X pirate@x.fr Bcc: tous@x.fr via Bonii" <rappels@exemple.fr>');
    expect(nomExpediteur("a".repeat(80))).toHaveLength(60);
  });
});

describe("invitationChauffeur", () => {
  const m = invitationChauffeur({ nom: "Paul <b>", entreprise: "Martin & fils", lien: "https://bonii.test/acces?jeton=abc&x=1" });
  it("porte le lien, la durée et l'entreprise", () => {
    expect(m.sujet).toBe("Votre accès chauffeur à Bonii, de la part de Martin & fils");
    expect(m.texte).toContain("https://bonii.test/acces?jeton=abc&x=1");
    expect(m.texte).toContain("expire dans 24 h");
  });
  it("échappe le HTML", () => {
    expect(m.html).toContain("Bonjour Paul &#60;b&#62;,");
    expect(m.html).toContain("Martin &#38; fils vous a ajouté");
    expect(m.html).toContain('href="https://bonii.test/acces?jeton=abc&#38;x=1"');
    expect(m.html).not.toContain("<b>");
  });
});
