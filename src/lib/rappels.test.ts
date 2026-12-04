import { describe, expect, it } from "vitest";
import { lienDesabonnement, lireDesabonnement, rappelDuMatin, relancesDuMatin } from "./rappels";

const noms = new Map([["d1", "Transports Martin"], ["d2", "Garage <Dupont> & fils"]]);
const r = (donneur_ordre_id: string, prevue_le: string, objet = "Rappeler") => ({ donneur_ordre_id, prevue_le, objet });

describe("relancesDuMatin", () => {
  // 2026-12-08 est un mardi, 2026-12-07 un lundi.
  it("rappelle les relances du jour, pas les autres", () => {
    const liste = [r("d1", "2026-12-08", "Envoyer le devis"), r("d2", "2026-12-09"), r("d2", "2026-12-01")];
    expect(relancesDuMatin(liste, noms, "2026-12-08")).toEqual([{ donneurId: "d1", texte: "Transports Martin : Envoyer le devis (aujourd'hui)" }]);
  });
  it("le lundi, rappelle aussi celles en retard, la plus ancienne d'abord", () => {
    const liste = [r("d1", "2026-12-07"), r("d2", "2026-12-04"), r("d1", "2026-12-08")];
    expect(relancesDuMatin(liste, noms, "2026-12-07").map((l) => l.texte)).toEqual([
      "Garage <Dupont> & fils : Rappeler (en retard de 3 jours)",
      "Transports Martin : Rappeler (aujourd'hui)",
    ]);
  });
});

describe("rappelDuMatin", () => {
  const base = { entreprise: "Test", aujourdhui: "2026-12-08", site: "https://bonii.test", desabonnement: "https://bonii.test/desabonnement?x" };
  it("n'envoie rien quand il n'y a rien à faire", () => {
    expect(rappelDuMatin({ ...base, relances: [], vehicules: [] })).toBeNull();
  });
  it("résume dans le sujet, met les liens et échappe le HTML", () => {
    const m = rappelDuMatin({ ...base, relances: [{ donneurId: "d2", texte: "Garage <Dupont> & fils : Rappeler (aujourd'hui)" }], vehicules: ["Fourgon : assurance dans 7 jours.", "Camion : pneus aujourd'hui."] })!;
    expect(m.sujet).toMatch(/^Bonii : 1 relance et 2 véhicules à surveiller \(/);
    expect(m.texte).toContain("- Garage <Dupont> & fils : Rappeler (aujourd'hui)");
    expect(m.texte).toContain("Ne plus recevoir ce rappel : https://bonii.test/desabonnement?x");
    expect(m.html).toContain('href="https://bonii.test/carnet/fiche?id=d2"');
    expect(m.html).toContain("Garage &#60;Dupont&#62; &#38; fils");
    expect(m.html).not.toContain("<Dupont>");
  });
  it("sans relance, pas de rubrique relances", () => {
    const m = rappelDuMatin({ ...base, relances: [], vehicules: ["Fourgon : assurance dans 7 jours."] })!;
    expect(m.sujet).toMatch(/^Bonii : 1 véhicule à surveiller/);
    expect(m.texte).not.toContain("Relances");
  });
});

describe("lien de désabonnement", () => {
  const e = "11111111-1111-1111-1111-111111111111", u = "22222222-2222-2222-2222-222222222222", autre = "33333333-3333-3333-3333-333333333333";
  const params = (lien: string) => new URL(lien).searchParams;
  it("se relit avec la bonne clé", () => {
    expect(lireDesabonnement(params(lienDesabonnement("https://x.test", e, u, "cle")), "cle")).toEqual({ entreprise: e, user: u });
  });
  it("refuse une autre clé, une personne changée ou une signature absente", () => {
    const p = params(lienDesabonnement("https://x.test", e, u, "cle"));
    expect(lireDesabonnement(p, "autre-cle")).toBeNull();
    expect(lireDesabonnement(p, "")).toBeNull();
    const change = new URLSearchParams(p); change.set("u", autre);
    expect(lireDesabonnement(change, "cle")).toBeNull();
    const sans = new URLSearchParams(p); sans.delete("s");
    expect(lireDesabonnement(sans, "cle")).toBeNull();
  });
});
