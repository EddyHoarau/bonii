import { describe, expect, it } from "vitest";
import { DEFAULTS, tournee } from "@/moteur";
import { COUTS_VEHICULE, coutsDuVehicule, echeancesProches, kmAvantVidange, lireEntreeCarnet, lireVehicule } from "./vehicules";
import { lireDocument, nomDeFichier, nomSur } from "./documents";

const lire = (o: Record<string, string>) => (cle: string) => o[cle] ?? "";

describe("lireVehicule", () => {
  it("garde les champs remplis et laisse les autres vides", () => {
    expect(lireVehicule(lire({ nom: " Master 2 ", immatriculation: "ab-123-cd", conso: "9,5", pneus_le: "2027-03-01", vidange_km: "130 000" }))).toEqual({
      fiche: {
        nom: "Master 2", immatriculation: "AB-123-CD", vidange_km: 130000, conso: 9.5, vehicule: null, assurance: null, entretien: null,
        controle_technique_le: null, assurance_le: null, pneus_le: "2027-03-01", antipollution_le: null,
      },
    });
  });
  it("accepte un coût à zéro, qui n'est pas un coût vide", () => {
    const lu = lireVehicule(lire({ nom: "Kangoo", vehicule: "0" }));
    expect("fiche" in lu && lu.fiche.vehicule).toBe(0);
  });
  it("refuse un nom vide, un coût négatif ou du texte, une date fausse", () => {
    expect(lireVehicule(lire({ nom: "" }))).toHaveProperty("erreur");
    expect(lireVehicule(lire({ nom: "A", conso: "-1" }))).toHaveProperty("erreur");
    expect(lireVehicule(lire({ nom: "A", assurance: "cher" }))).toHaveProperty("erreur");
    expect(lireVehicule(lire({ nom: "A", assurance_le: "demain" }))).toHaveProperty("erreur");
    expect(lireVehicule(lire({ nom: "A", vidange_km: "12,5" }))).toHaveProperty("erreur");
    expect(lireVehicule(lire({ nom: "A", vidange_km: "-1" }))).toHaveProperty("erreur");
  });
});

describe("coutsDuVehicule", () => {
  it("ne remplace que les coûts renseignés, zéro compris", () => {
    expect(coutsDuVehicule({ conso: 8, vehicule: 0, assurance: null, entretien: null })).toEqual({ conso: 8, vehicule: 0 });
  });
  it("change bien le résultat du moteur", () => {
    const avant = tournee(DEFAULTS).marge;
    const apres = tournee({ ...DEFAULTS, ...coutsDuVehicule({ conso: 8, vehicule: 450, assurance: null, entretien: null }) }).marge;
    // 150 km x 22 jours = 3 300 km : 2 L/100 de moins à 1,45 € = 95,70 €, plus 150 € de loyer en moins.
    expect(apres - avant).toBeCloseTo(245.7, 2);
  });
  it("porte sur les quatre coûts liés au véhicule", () => {
    expect(COUTS_VEHICULE.map((d) => d[0])).toEqual(["conso", "vehicule", "assurance", "entretien"]);
  });
});

describe("echeancesProches", () => {
  it("compte les échéances dépassées ou à 30 jours au plus", () => {
    const vehicules = [
      { controle_technique_le: "2026-11-01", assurance_le: "2026-12-22", pneus_le: "2026-12-23" }, // dépassée, à 30 jours, à 31 jours
      { controle_technique_le: null, assurance_le: "2026-11-22" },                                   // aujourd'hui
    ];
    expect(echeancesProches(vehicules, "2026-11-22")).toBe(3);
  });
  it("compte la vidange à 1 000 km au plus, ou dépassée, et l'ignore sans compteur", () => {
    expect(echeancesProches([{ km: 129000, vidange_km: 130000 }, { km: 131000, vidange_km: 130000 }], "2026-11-22")).toBe(2);
    expect(echeancesProches([{ km: 128999, vidange_km: 130000 }, { km: null, vidange_km: 130000 }], "2026-11-22")).toBe(0);
  });
});

describe("kmAvantVidange", () => {
  it("donne les kilomètres restants, négatifs une fois dépassée", () => {
    expect(kmAvantVidange({ km: 120000, vidange_km: 130000 })).toBe(10000);
    expect(kmAvantVidange({ km: 131000, vidange_km: 130000 })).toBe(-1000);
    expect(kmAvantVidange({ km: null, vidange_km: 130000 })).toBeNull();
  });
});

describe("lireEntreeCarnet", () => {
  const ajd = "2026-12-03";
  it("lit un relevé et une intervention complète", () => {
    expect(lireEntreeCarnet(lire({ type: "releve", le: ajd, km: "120 500" }), ajd)).toEqual({ fiche: { le: ajd, type: "releve", km: 120500, cout: null, note: null } });
    expect(lireEntreeCarnet(lire({ type: "vidange", le: "2026-11-30", km: "118000", cout: "180,50", note: " Garage du centre " }), ajd))
      .toEqual({ fiche: { le: "2026-11-30", type: "vidange", km: 118000, cout: 180.5, note: "Garage du centre" } });
  });
  it("refuse un type inconnu, une date future, un relevé sans kilométrage, un coût négatif", () => {
    expect(lireEntreeCarnet(lire({ type: "vol", le: ajd }), ajd)).toHaveProperty("erreur");
    expect(lireEntreeCarnet(lire({ type: "pneus", le: "2026-12-04" }), ajd)).toHaveProperty("erreur");
    expect(lireEntreeCarnet(lire({ type: "releve", le: ajd }), ajd)).toHaveProperty("erreur");
    expect(lireEntreeCarnet(lire({ type: "autre", le: ajd, cout: "-5" }), ajd)).toHaveProperty("erreur");
    expect(lireEntreeCarnet(lire({ type: "autre", le: ajd, km: "1.5" }), ajd)).toHaveProperty("erreur");
  });
});

describe("documents", () => {
  it("nettoie le nom du fichier et retire le numéro d'envoi à l'affichage", () => {
    expect(nomSur("Licence n°2 Été.pdf")).toBe("Licence-n-2-Ete.pdf");
    expect(nomSur("../../")).toBe("document");
    expect(nomDeFichier("0f8fad5b-d9cb-469f-a165-70867728950e_Licence.pdf")).toBe("Licence.pdf");
  });
  it("refuse un fichier vide, trop lourd ou d'un autre type", () => {
    expect(lireDocument(new File(["%PDF"], "a.pdf", { type: "application/pdf" }))).toHaveProperty("nom", "a.pdf");
    expect(lireDocument(new File([], "a.pdf", { type: "application/pdf" }))).toHaveProperty("erreur");
    expect(lireDocument(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.pdf", { type: "application/pdf" }))).toHaveProperty("erreur");
    expect(lireDocument(new File(["x"], "a.exe", { type: "application/x-msdownload" }))).toHaveProperty("erreur");
    expect(lireDocument("pas un fichier")).toHaveProperty("erreur");
  });
});
