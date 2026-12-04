import { describe, expect, it } from "vitest";
import { alertesEcheances, court, lireAbonnement } from "./notifications";

const v = (nom: string, autre: Record<string, unknown> = {}) => ({ nom, km: null, vidange_km: null, ...autre });

describe("alertesEcheances", () => {
  // 2026-12-08 est un mardi, 2026-12-07 un lundi.
  it("prévient à J-30, J-7, J-1 et le jour même, pas entre", () => {
    const liste = [
      v("A", { controle_technique_le: "2027-01-07" }), // J-30
      v("B", { assurance_le: "2026-12-15" }),          // J-7
      v("C", { pneus_le: "2026-12-09" }),              // J-1
      v("D", { antipollution_le: "2026-12-08" }),      // J0
      v("E", { assurance_le: "2026-12-20" }),          // J-12 : rien
      v("F", { assurance_le: "2026-12-01" }),          // en retard, mais pas lundi
    ];
    expect(alertesEcheances(liste, "2026-12-08")).toEqual([
      "A : contrôle technique dans 30 jours.",
      "B : assurance dans 7 jours.",
      "C : pneus dans 1 jour.",
      "D : antipollution aujourd'hui.",
    ]);
  });
  it("le lundi, rappelle aussi les retards et la vidange proche", () => {
    const liste = [
      v("F", { assurance_le: "2026-12-01" }),
      v("G", { km: 99_500, vidange_km: 100_000 }),
      v("H", { km: 101_200, vidange_km: 100_000 }),
      v("I", { km: 50_000, vidange_km: 100_000 }),
    ];
    expect(alertesEcheances(liste, "2026-12-07")).toEqual([
      "F : assurance en retard de 6 jours.",
      "G : vidange dans 500 km.",
      "H : vidange dépassée de 1 200 km.",
    ]);
    expect(alertesEcheances(liste, "2026-12-08")).toEqual([]);
  });
  it("regroupe les points d'un même véhicule", () => {
    expect(alertesEcheances([v("A", { assurance_le: "2026-12-15", pneus_le: "2026-12-08" })], "2026-12-08"))
      .toEqual(["A : assurance dans 7 jours, pneus aujourd'hui."]);
  });
});

describe("lireAbonnement", () => {
  const ok = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "x".repeat(87), auth: "y".repeat(22) } };
  it("garde un abonnement complet", () => expect(lireAbonnement(ok)).toEqual({ endpoint: ok.endpoint, p256dh: "x".repeat(87), auth: "y".repeat(22) }));
  it("refuse le reste", () => {
    expect(lireAbonnement(null)).toBeNull();
    expect(lireAbonnement({ ...ok, endpoint: "http://fcm.googleapis.com/x" })).toBeNull();
    expect(lireAbonnement({ endpoint: ok.endpoint, keys: {} })).toBeNull();
    expect(lireAbonnement({ ...ok, keys: { p256dh: "x".repeat(300), auth: "y" } })).toBeNull();
  });
});

it("court coupe proprement", () => {
  expect(court("  un\n deux  ")).toBe("un deux");
  expect(court("a".repeat(200), 10)).toBe("a".repeat(9) + "…");
});
