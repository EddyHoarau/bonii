import { describe, expect, it } from "vitest";
import { etatSignalement, lireSignalement, resumeControle, trierSignalements } from "./signalements";

const lire = (o: Record<string, string>) => (cle: string) => o[cle] ?? "";

describe("lireSignalement", () => {
  it("lit une panne avec son urgence", () => {
    expect(lireSignalement(lire({ type: "panne", urgence: "vite", note: " Voyant moteur ", km: "124 500" }))).toEqual({
      fiche: { type: "panne", urgence: "vite", km: 124500, note: "Voyant moteur", carrosserie: null, vitrage: null, interieur: null, equipements: null },
    });
  });
  it("refuse un problème sans urgence ou d'un type inconnu", () => {
    expect(lireSignalement(lire({ type: "panne" }))).toHaveProperty("erreur");
    expect(lireSignalement(lire({ type: "crevaison", urgence: "vite" }))).toHaveProperty("erreur");
  });
  it("lit un contrôle complet, sans urgence", () => {
    const lu = lireSignalement(lire({ type: "controle", carrosserie: "ok", vitrage: "probleme", interieur: "ok", equipements: "ok" }));
    expect(lu).toEqual({ fiche: { type: "controle", urgence: null, km: null, note: null, carrosserie: true, vitrage: false, interieur: true, equipements: true } });
  });
  it("refuse un contrôle incomplet, un kilométrage faux ou un commentaire trop long", () => {
    expect(lireSignalement(lire({ type: "controle", carrosserie: "ok" }))).toHaveProperty("erreur");
    expect(lireSignalement(lire({ type: "panne", urgence: "vite", km: "12,5" }))).toHaveProperty("erreur");
    expect(lireSignalement(lire({ type: "panne", urgence: "vite", note: "x".repeat(1001) }))).toHaveProperty("erreur");
  });
});

describe("affichage", () => {
  it("résume un contrôle", () => {
    expect(resumeControle({ carrosserie: true, vitrage: false, interieur: false, equipements: true })).toBe("Problème : vitrage, intérieur");
    expect(resumeControle({ carrosserie: true, vitrage: true, interieur: true, equipements: true })).toBe("Tout est OK");
  });
  it("colore selon l'urgence tant que ce n'est pas réglé", () => {
    expect(etatSignalement({ statut: "nouveau", urgence: "immobilise", a_traiter: true })).toBe("bad");
    expect(etatSignalement({ statut: "en_cours", urgence: "vite", a_traiter: true })).toBe("warn");
    expect(etatSignalement({ statut: "regle", urgence: "immobilise", a_traiter: true })).toBe("ok");
    expect(etatSignalement({ statut: "nouveau", urgence: null, a_traiter: true })).toBe("warn");
  });
  it("met en haut les nouveaux, puis le plus urgent, puis le plus récent", () => {
    const s = (id: string, statut: string, urgence: string | null, a_traiter: boolean, cree_le: string) => ({ id, statut, urgence, a_traiter, cree_le });
    const liste = [
      s("regle", "regle", "immobilise", true, "2026-12-04T10:00"),
      s("controle-ok", "nouveau", null, false, "2026-12-04T11:00"),
      s("en-cours", "en_cours", "immobilise", true, "2026-12-04T09:00"),
      s("vite", "nouveau", "vite", true, "2026-12-04T12:00"),
      s("immobilise", "nouveau", "immobilise", true, "2026-12-03T08:00"),
      s("controle-ko", "nouveau", null, true, "2026-12-04T13:00"),
    ];
    expect(trierSignalements(liste).map((x) => x.id)).toEqual(["immobilise", "vite", "controle-ko", "en-cours", "controle-ok", "regle"]);
  });
});
