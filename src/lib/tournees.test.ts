import { describe, expect, it } from "vitest";
import { bilanLivraisons, dureeFr, enRetard, etatLivraison, heureLivraison, regrouperAdresses, heureParis, instantParis, lireGeocodage, lireLecture, lireOptimisation, lireTournee, reprise, requeteOptimisation } from "./tournees";

const lire = (o: Record<string, string>) => (cle: string) => o[cle] ?? "";
const base = { nom: "Nancy centre", jour: "2026-11-23", depart: "12 rue Saint-Dizier 54000 Nancy", heure_depart: "08:00", minutes_par_colis: "1,5" };

describe("lireTournee", () => {
  it("accepte une tournée complète, avec l'heure telle que la base la renvoie", () => {
    expect(lireTournee(lire({ ...base, heure_depart: "07:30:00" }))).toEqual({
      fiche: { nom: "Nancy centre", jour: "2026-11-23", depart: "12 rue Saint-Dizier 54000 Nancy", heure_depart: "07:30", minutes_par_colis: 1.5, arrivee_mode: "depart", arrivee: null },
    });
  });
  it("garde l'adresse d'arrivée seulement si elle est choisie", () => {
    const fiche = (o: Record<string, string>) => { const r = lireTournee(lire({ ...base, ...o })); return "fiche" in r ? [r.fiche.arrivee_mode, r.fiche.arrivee] : r; };
    expect(fiche({ arrivee_mode: "adresse", arrivee: " 3 rue des Carmes 54000 Nancy " })).toEqual(["adresse", "3 rue des Carmes 54000 Nancy"]);
    expect(fiche({ arrivee_mode: "dernier", arrivee: "ignorée" })).toEqual(["dernier", null]);
    expect(fiche({ arrivee_mode: "adresse", arrivee: " " })).toHaveProperty("erreur");
    expect(fiche({ arrivee_mode: "lune" })).toHaveProperty("erreur");
  });
  it("refuse un nom vide, une date ou une heure fausse, un temps par arrêt absurde", () => {
    for (const faux of [{ nom: " " }, { jour: "demain" }, { depart: "" }, { heure_depart: "25:00" }, { minutes_par_colis: "500" }, { minutes_par_colis: "vite" }]) {
      expect(lireTournee(lire({ ...base, ...faux }))).toHaveProperty("erreur");
    }
  });
});

describe("regrouperAdresses", () => {
  it("une adresse répétée devient un seul arrêt avec autant de colis ; lignes vides retirées", () => {
    expect(regrouperAdresses(" 3 rue des Carmes   54000 Nancy \r\n\n3 RUE DES CARMES 54000 NANCY\n8 place Stanislas 54000 Nancy\n3 rue des carmes 54000 nancy")).toEqual([
      { adresse: "3 rue des Carmes 54000 Nancy", colis: 3 }, { adresse: "8 place Stanislas 54000 Nancy", colis: 1 },
    ]);
  });
});

describe("lireLecture", () => {
  const reponse = (texte: string, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "thinking" }, { type: "text", text: texte }] });
  it("sort les adresses du bloc de texte, nettoyées, doublons gardés (un par colis)", () => {
    expect(lireLecture(reponse('{"adresses":["3 rue des Carmes 54000 Nancy"," ",42,"3 rue des carmes 54000 nancy"]}'))).toEqual({ adresses: ["3 rue des Carmes 54000 Nancy", "3 rue des carmes 54000 nancy"] });
  });
  it("renvoie un message si la réponse est coupée, refusée ou illisible", () => {
    expect(lireLecture(reponse('{"adresses":["3 rue', "max_tokens"))).toHaveProperty("erreur");
    expect(lireLecture(reponse("Je ne peux pas.", "refusal"))).toHaveProperty("erreur");
    expect(lireLecture(reponse('{"autre":1}'))).toHaveProperty("erreur");
    expect(lireLecture(null)).toHaveProperty("erreur");
  });
});

describe("lireGeocodage", () => {
  const trouve = (score: number) => ({ features: [{ geometry: { type: "Point", coordinates: [6.18, 48.69] }, properties: { label: "8 Place Stanislas 54000 Nancy", score } }] });
  it("lit longitude puis latitude et juge la fiabilité au score", () => {
    expect(lireGeocodage(trouve(0.95))).toEqual({ lat: 48.69, lon: 6.18, reconnue: "8 Place Stanislas 54000 Nancy", fiable: true });
    expect(lireGeocodage(trouve(0.4))?.fiable).toBe(false);
  });
  it("alerte quand la rue ou le code postal trouvés ne sont pas ceux tapés, même avec un bon score", () => {
    const rep = (label: string, street: string, postcode = "54000") =>
      ({ features: [{ geometry: { coordinates: [6.18, 48.69] }, properties: { label, street, postcode, housenumber: label.split(" ")[0], type: "housenumber", score: 0.74 } }] });
    expect(lireGeocodage(rep("1 Rue de la Côte 54000 Nancy", "Rue de la Côte"), "1 rue de la Gare 54000 Nancy")?.fiable).toBe(false);
    expect(lireGeocodage(rep("12 Rue Saint Dizier 54000 Nancy", "Rue Saint Dizier"), "12 rue St-Dizier 54000 Nancy")?.fiable).toBe(true);
    expect(lireGeocodage(rep("4 Boulevard Foch 54000 Nancy", "Boulevard Foch"), "4 bd foch nancy")?.fiable).toBe(true);
    expect(lireGeocodage(rep("3 Rue de l'Église 54100 Nancy", "Rue de l'Église", "54100"), "3 rue de l'eglise 54000 Nancy")?.fiable).toBe(false);
    const place = { features: [{ geometry: { coordinates: [6.18, 48.69] }, properties: { label: "Place Stanislas 54000 Nancy", name: "Place Stanislas", type: "street", postcode: "54000", score: 0.97 } }] };
    expect(lireGeocodage(place, "Place Stanislas 54000 Nancy")?.fiable).toBe(true);
    // Numéro tapé mais rue seule trouvée : la position serait le milieu de la rue.
    expect(lireGeocodage(place, "8 place Stanislas 54000 Nancy")?.fiable).toBe(false);
    expect(lireGeocodage(rep("12 bis Rue Saint Dizier 54000 Nancy", "Rue Saint Dizier"), "12bis rue Saint-Dizier 54000 Nancy")?.fiable).toBe(true);
  });
  it("renvoie null quand rien n'est trouvé", () => {
    expect(lireGeocodage({ features: [] })).toBeNull();
    expect(lireGeocodage(null)).toBeNull();
  });
});

describe("heures de Paris", () => {
  it("convertit en hiver (UTC+1) comme en été (UTC+2)", () => {
    expect(instantParis("2026-11-23", "08:00").toISOString()).toBe("2026-11-23T07:00:00.000Z");
    expect(instantParis("2026-07-15", "08:00:00").toISOString()).toBe("2026-07-15T06:00:00.000Z");
    expect(heureParis("2026-07-15T06:42:10Z")).toBe("08:42");
    expect(heureParis("2026-11-23T23:05:00Z")).toBe("00:05");
  });
});

describe("livraison", () => {
  const a = (colis: number, livre_le: string | null, absent_le: string | null) => ({ colis, livre_le, absent_le });
  it("dit où en est la tournée, avec les colis à replacer", () => {
    expect(bilanLivraisons([a(1, null, null), a(2, null, null)])).toBeNull();
    expect(bilanLivraisons([a(1, "2026-12-03T09:00:00Z", null), a(2, null, null)])).toBe("1 livré sur 2");
    expect(bilanLivraisons([a(1, "2026-12-03T09:00:00Z", null), a(1, "2026-12-03T09:10:00Z", null), a(3, null, "2026-12-03T09:20:00Z"), a(1, null, null)]))
      .toBe("2 livrés, 1 absent (3 colis à replacer) sur 4");
    expect(bilanLivraisons([a(3, null, "2026-12-03T09:20:00Z"), a(2, null, "2026-12-03T09:30:00Z")])).toBe("2 absents (5 colis à replacer) sur 2");
  });
  it("donne l'état et l'heure de chaque arrêt", () => {
    expect(etatLivraison(a(1, null, null))).toBe("a_livrer");
    expect(etatLivraison(a(1, "2026-12-03T09:00:00Z", null))).toBe("livre");
    expect(etatLivraison(a(1, null, "2026-12-03T09:00:00Z"))).toBe("absent");
    expect(heureLivraison(a(1, null, "2026-12-03T10:05:00Z"))).toBe("Absent à 11:05");
    expect(heureLivraison(a(1, "2026-12-03T09:42:00Z", null))).toBe("Livré à 10:42");
    expect(heureLivraison(a(1, null, null))).toBeNull();
  });
});

describe("ordre de passage", () => {
  const t = { jour: "2026-11-23", heure_depart: "08:00", minutes_par_colis: 1.5, depart_lat: 48.69, depart_lon: 6.18, arrivee_mode: "depart" as const, arrivee_lat: null, arrivee_lon: null };
  const arrets = [{ lat: 48.7, lon: 6.2, colis: 1, avant: null }, { lat: 48.68, lon: 6.17, colis: 3, avant: "12:00:00" }];
  it("demande un véhicule qui part du dépôt et y revient, une livraison par arrêt, temps selon les colis", () => {
    const r = requeteOptimisation(t, arrets);
    expect(r.considerRoadTraffic).toBe(true);
    expect(r.model.shipments).toHaveLength(2);
    expect(r.model.shipments[0].deliveries[0]).toEqual({ arrivalLocation: { latitude: 48.7, longitude: 6.2 }, duration: "90s" });
    expect(r.model.vehicles[0].startLocation).toEqual(r.model.vehicles[0].endLocation);
    expect([r.model.globalStartTime, r.model.globalEndTime]).toEqual(["2026-11-23T07:00:00.000Z", "2026-11-24T07:00:00.000Z"]);
  });
  it("« livrer avant midi » est un horaire souple à l'heure de Paris : l'arrêt n'est jamais écarté", () => {
    const livraison = requeteOptimisation(t, arrets).model.shipments[1].deliveries[0];
    expect(livraison.duration).toBe("270s");
    expect(livraison.timeWindows).toEqual([{ softEndTime: "2026-11-23T11:00:00.000Z", costPerHourAfterSoftEndTime: 1000 }]);
    expect(requeteOptimisation(t, arrets).model.shipments[1]).not.toHaveProperty("penaltyCost");
  });
  it("arrivée à une autre adresse, ou fin au dernier arrêt", () => {
    expect(requeteOptimisation({ ...t, arrivee_mode: "adresse", arrivee_lat: 48.6, arrivee_lon: 6.1 }, arrets).model.vehicles[0].endLocation).toEqual({ latitude: 48.6, longitude: 6.1 });
    expect(requeteOptimisation({ ...t, arrivee_mode: "dernier" }, arrets).model.vehicles[0]).not.toHaveProperty("endLocation");
  });
  it("pendant la tournée, repart du dernier arrêt marqué, maintenant", () => {
    const m = (lat: number | null, livre_le: string | null, absent_le: string | null) => ({ lat, lon: lat === null ? null : 6.2, colis: 1, livre_le, absent_le });
    const marques = [m(48.71, "2026-11-23T08:10:00Z", null), m(48.72, null, "2026-11-23T08:40:00Z"), m(null, "2026-11-23T09:00:00Z", null)];
    const maintenant = new Date("2026-11-23T09:05:30.400Z");
    // Le plus récent sans position est ignoré ; l'absent de 09:40 à Paris est le dernier placé.
    expect(reprise(t, marques, maintenant)).toEqual({ point: { lat: 48.72, lon: 6.2 }, instant: new Date("2026-11-23T09:05:30Z") });
    expect(reprise(t, [m(null, "2026-11-23T09:00:00Z", null)], maintenant)?.point).toEqual({ lat: 48.69, lon: 6.18 });
    expect(reprise(t, [], maintenant)).toBeNull();
    expect(reprise(t, marques, new Date("2026-11-23T06:30:00Z"))).toBeNull(); // avant 08:00 à Paris
    expect(reprise(t, marques, new Date("2026-11-24T09:00:00Z"))).toBeNull(); // un autre jour
    const r = requeteOptimisation(t, arrets, reprise(t, marques, maintenant));
    expect(r.model.vehicles[0].startLocation).toEqual({ latitude: 48.72, longitude: 6.2 });
    expect(r.model.vehicles[0].endLocation).toEqual({ latitude: 48.69, longitude: 6.18 });
    expect(r.model.globalStartTime).toBe("2026-11-23T09:05:30.000Z");
    // « Avant 12:00 » n'est pas encore passé ; un horaire dépassé compte à partir de maintenant.
    expect(r.model.shipments[1].deliveries[0].timeWindows?.[0].softEndTime).toBe("2026-11-23T11:00:00.000Z");
    const tard = requeteOptimisation(t, [{ ...arrets[1], avant: "09:30" }], reprise(t, marques, maintenant));
    expect(tard.model.shipments[0].deliveries[0].timeWindows?.[0].softEndTime).toBe("2026-11-23T09:05:30.000Z");
  });
  it("repère une arrivée après l'heure limite", () => {
    expect([enRetard("12:05:00", "12:00:00"), enRetard("11:59", "12:00:00"), enRetard(null, "12:00"), enRetard("12:30", null)]).toEqual([true, false, false, false]);
  });
  it("lit l'ordre, les heures d'arrivée, la distance et la durée ; un index absent vaut 0", () => {
    const reponse = {
      routes: [{
        vehicleStartTime: "2026-11-23T07:00:00Z", vehicleEndTime: "2026-11-23T08:10:00Z",
        visits: [{ shipmentIndex: 2, startTime: "2026-11-23T07:12:00Z" }, { startTime: "2026-11-23T07:30:00Z" }],
        metrics: { travelDistanceMeters: 23456 },
      }],
      skippedShipments: [{ index: 1 }],
    };
    expect(lireOptimisation(reponse, 3)).toEqual({ passages: [{ index: 2, arrivee: "08:12" }, { index: 0, arrivee: "08:30" }], oublies: [1], km: 23.5, minutes: 70, fin: "09:10" });
  });
  it("refuse une réponse vide, un index hors liste ou en double", () => {
    expect(lireOptimisation({ routes: [{}] }, 3)).toHaveProperty("erreur");
    expect(lireOptimisation({ routes: [{ visits: [{ shipmentIndex: 7, startTime: "2026-11-23T07:12:00Z" }] }] }, 3)).toHaveProperty("erreur");
    expect(lireOptimisation({ routes: [{ visits: [{ startTime: "2026-11-23T07:12:00Z" }, { startTime: "2026-11-23T07:20:00Z" }] }] }, 3)).toHaveProperty("erreur");
  });
  it("écrit la durée en clair", () => {
    expect([dureeFr(45), dureeFr(60), dureeFr(340)]).toEqual(["45 min", "1 h 00", "5 h 40"]);
  });
});
