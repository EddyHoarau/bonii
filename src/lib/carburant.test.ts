import { describe, expect, it } from "vitest";
import { cadre, horsTaxe, lireStations, prixMedian, stationsProches, type Station } from "./carburant";

const st = (id: string, prix: number, lat: number, lon: number, maj = "2026-12-04T00:01:00+00:00"): Station =>
  ({ id, adresse: "A", ville: "V", prix, maj, auto: false, lat, lon });

describe("cadre", () => {
  it("entoure les points avec une marge, arrondi vers l'extérieur", () => {
    const [s, o, n, e] = cadre([{ lat: 48.6936, lon: 6.1832 }, { lat: 48.7, lon: 6.2 }])!;
    expect(s).toBeLessThan(48.6936 - 0.017); expect(n).toBeGreaterThan(48.7 + 0.017);
    expect(o).toBeLessThan(6.1832 - 0.026); expect(e).toBeGreaterThan(6.2 + 0.026);
    for (const x of [s, o, n, e]) expect(Math.round(x * 100) / 100).toBeCloseTo(x, 10);
  });
  it("rien sans point connu", () => expect(cadre([])).toBeNull());
});

describe("lireStations", () => {
  it("garde les stations complètes et met les capitales en forme", () => {
    const l = lireStations({ results: [
      { id: 54520007, adresse: "5 AVENUE DE LA RESISTANCE", ville: "Laxou", gazole_prix: 1.974, gazole_maj: "2026-12-04T00:01:00+00:00", horaires_automate_24_24: "Oui", geom: { lat: 48.69, lon: 6.13 } },
      { id: 2, adresse: "x", gazole_prix: null, gazole_maj: "2026-12-04", geom: { lat: 48, lon: 6 } },
      { id: 3, adresse: "x", gazole_prix: 1.9, gazole_maj: "2026-12-04", geom: null },
      { id: 4, adresse: "x", gazole_prix: 19.9, gazole_maj: "2026-12-04", geom: { lat: 48, lon: 6 } },
    ] });
    expect(l).toEqual([{ id: "54520007", adresse: "5 Avenue de la Resistance", ville: "Laxou", prix: 1.974, maj: "2026-12-04T00:01:00+00:00", auto: true, lat: 48.69, lon: 6.13 }]);
    expect(lireStations(null)).toEqual([]);
  });
});

describe("stationsProches", () => {
  const depot = { lat: 48.6936, lon: 6.1832 };
  it("les moins chères à moins de 2 km, sans les vieux prix", () => {
    const l = stationsProches([
      st("loin", 1.5, 48.8, 6.18),                                  // 12 km
      st("vieux", 1.6, 48.694, 6.184, "2026-11-20T00:00:00+00:00"), // prix de 14 jours
      st("b", 1.98, 48.70, 6.19),
      st("a", 1.97, 48.69, 6.18),
      st("a-pres", 1.97, 48.6937, 6.1833),
    ], [depot], "2026-12-04");
    expect(l.map((s) => s.id)).toEqual(["a-pres", "a", "b"]);
    expect(l[0].km).toBeLessThan(0.1);
  });
  it("cinq au plus", () => {
    const l = stationsProches(Array.from({ length: 8 }, (_, i) => st(String(i), 1.9 + i / 100, 48.6936, 6.1832)), [depot], "2026-12-04");
    expect(l).toHaveLength(5);
  });
});

describe("prix", () => {
  it("hors taxe : TVA de 20 % retirée, au centime", () => expect(horsTaxe(1.974)).toBe(1.65));
  it("médiane des prix récents", () => {
    expect(prixMedian([st("1", 1.9, 0, 0), st("2", 2.1, 0, 0), st("3", 1.95, 0, 0), st("4", 1.0, 0, 0, "2026-10-01T00:00:00+00:00")], "2026-12-04"))
      .toEqual({ ttc: 1.95, ht: 1.63, nb: 3 });
    expect(prixMedian([st("1", 1.9, 0, 0), st("2", 2.0, 0, 0)], "2026-12-04")).toEqual({ ttc: 1.95, ht: 1.63, nb: 2 });
    expect(prixMedian([], "2026-12-04")).toBeNull();
  });
});
