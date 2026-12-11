import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseQuantity, pricePerUnit, categorize, haversineKm, bestOffer, sortOffers } from "../src/categorize.js";
import type { Offer } from "../../shared/types.js";

const mk = (pricePerUnit: number, km: number, validTo: string): Offer => ({
  id: "x", atomic: "Latte", macro: "Latticini", product: "Latte", brand: "X",
  format: "1 L", quantityValue: 1, quantityUnit: "l", price: pricePerUnit,
  pricePerUnit, pricePerUnitLabel: "€/L",
  store: { id: "s", chain: "Conad", name: "Conad", address: "", city: "Roma", cap: "00100", lat: 41.9, lng: 12.5, distanceKm: km },
  validFrom: "2026-12-08", validTo, source: "demo",
});

describe("parseQuantity", () => {
  it("500 g", () => assert.deepEqual(parseQuantity("500 g"), { value: 500, unit: "g" }));
  it("1 L", () => assert.deepEqual(parseQuantity("1 L"), { value: 1, unit: "l" }));
  it("6x330 ml", () => assert.deepEqual(parseQuantity("6x330 ml"), { value: 1980, unit: "ml" }));
  it("1,5 L con virgola", () => assert.deepEqual(parseQuantity("1,5 L"), { value: 1.5, unit: "l" }));
  it("750 ml", () => assert.deepEqual(parseQuantity("750 ml"), { value: 750, unit: "ml" }));
});

describe("pricePerUnit", () => {
  it("€/kg da grammi", () => assert.deepEqual(pricePerUnit(1.2, "250 g"), { value: 4.8, label: "€/kg" }));
  it("€/L da ml multipli", () => assert.deepEqual(pricePerUnit(3.2, "6x330 ml"), { value: 1.62, label: "€/L" }));
  it("€/L da litri", () => assert.deepEqual(pricePerUnit(1.85, "1,5 L"), { value: 1.23, label: "€/L" }));
});

describe("categorize", () => {
  it("Latte UHT -> Latte / Latticini", () => assert.deepEqual(categorize("Latte UHT Granarolo 1L"), { atomic: "Latte", macro: "Latticini" }));
  it("Ricotta -> Ricotta", () => assert.equal(categorize("Ricotta vaccina 250g")?.atomic, "Ricotta"));
  it("Olio extravergine -> Olio EVO", () => assert.equal(categorize("Olio extravergine d'oliva 1L")?.atomic, "Olio EVO"));
  it("prodotto sconosciuto -> null", () => assert.equal(categorize("Tappeto persiano"), null));
});

describe("haversine", () => {
  it("Roma centro -> Tiburtina ~4 km", () => {
    const d = haversineKm(41.9028, 12.4964, 41.915, 12.54);
    assert.ok(d > 3 && d < 5, `atteso ~4 km, ottenuto ${d}`);
  });
  it("stesso punto = 0", () => assert.equal(haversineKm(41.9, 12.5, 41.9, 12.5), 0));
});

describe("bestOffer / sortOffers", () => {
  const a = mk(0.9, 5, "2026-12-21");
  const b = mk(0.7, 8, "2026-12-14");
  const c = mk(1.1, 1, "2026-12-14");
  it("bestOffer = prezzo normalizzato più basso", () => assert.equal(bestOffer([a, b, c])?.pricePerUnit, 0.7));
  it("sort nearest", () => assert.deepEqual(sortOffers([a, b, c], "nearest").map((o) => o.pricePerUnit), [1.1, 0.9, 0.7]));
  it("sort expiring", () => assert.equal(sortOffers([a, b, c], "expiring")[0].validTo, "2026-12-14"));
  it("bestOffer vuoto = null", () => assert.equal(bestOffer([]), null));
});
