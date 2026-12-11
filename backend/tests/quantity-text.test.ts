import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseQuantityDetailed } from "../src/quantityParser.js";
import { italianTitle, displayTitle, cleanAddress, storeLabel } from "../src/textClean.js";
import { categorize, categorizeWithFallback, ATOMIC_CATALOG, sortOffers } from "../src/categorize.js";
import type { Offer } from "../../shared/types.js";

describe("quantityParser multipack", () => {
  it("6x330ml", () => { const r = parseQuantityDetailed(["Coca-Cola 6x330ml"], 3.3, "Coca-Cola"); assert.equal(r.value, 1980); assert.equal(r.unit, "ml"); assert.equal(r.pricePerUnitLabel, "€/L"); assert.equal(r.confidence, "verified"); });
  it("3x200g", () => { const r = parseQuantityDetailed(["3 x 200g"], 2.4, "Yogurt"); assert.equal(r.value, 600); assert.equal(r.pricePerUnit, 4); });
  it("2x1,5L", () => { const r = parseQuantityDetailed(["2x1,5L"], 1.8, "Acqua"); assert.equal(r.value, 3); assert.equal(r.unit, "l"); assert.equal(r.pricePerUnit, 0.6); });
  it("4x125 g", () => { const r = parseQuantityDetailed(["4x125 g"], 2, "Yogurt"); assert.equal(r.value, 500); });
});
describe("quantityParser pesi/volumi", () => {
  it("500g", () => assert.equal(parseQuantityDetailed(["Pasta 500g"], 1, "Pasta").pricePerUnit, 2));
  it("1kg", () => assert.equal(parseQuantityDetailed(["Riso 1kg"], 1.9, "Riso").pricePerUnitLabel, "€/kg"));
  it("750ml", () => assert.equal(parseQuantityDetailed(["Vino 750ml"], 3, "Vino").pricePerUnit, 4));
  it("20cl", () => { const r = parseQuantityDetailed(["Panna 20cl"], 0.69, "Panna"); assert.equal(r.value, 200); assert.equal(r.pricePerUnit, 3.45); });
  it("100gr", () => assert.equal(parseQuantityDetailed(["100gr"], 1, "Formaggio").value, 100));
  it("peso nei campi grezzi", () => { const r = parseQuantityDetailed(["Panna da cucina", "formato 200 ml conf."], 0.69, "Panna"); assert.equal(r.confidence, "verified"); assert.equal(r.value, 200); });
});
describe("quantityParser al peso/etto/ambiguo", () => {
  it("al kg dichiarato", () => { const r = parseQuantityDetailed(["Prosciutto al kg"], 19.9, "Prosciutto"); assert.equal(r.pricePerUnit, 19.9); assert.equal(r.confidence, "verified"); });
  it("€/kg dichiarato", () => assert.equal(parseQuantityDetailed(["€/kg 9,50"], 9.5, "Grana").pricePerUnitLabel, "€/kg"));
  it("all'etto dichiarato", () => { const r = parseQuantityDetailed(["Grana all'etto"], 0.95, "Grana"); assert.equal(r.pricePerUnit, 9.5); assert.equal(r.confidence, "verified"); });
  it("€/hg dichiarato", () => assert.equal(parseQuantityDetailed(["prezzo €/hg"], 0.95, "Grana").pricePerUnit, 9.5));
  it("Grana 0,95 senza peso = ambiguous, non 1pz verificato", () => { const r = parseQuantityDetailed(["Grana Padano DOP scelto"], 0.95, "Grana Padano DOP scelto"); assert.equal(r.confidence, "ambiguous"); assert.equal(r.formatLabel, "Peso non indicato"); });
  it("prosciutto economico senza peso = ambiguous", () => assert.equal(parseQuantityDetailed(["Prosciutto crudo"], 1.99, "Prosciutto crudo").confidence, "ambiguous"));
  it("passata senza peso = piece", () => assert.equal(parseQuantityDetailed(["Passata di pomodoro"], 0.69, "Passata").confidence, "piece"));
  it("rotoli", () => { const r = parseQuantityDetailed(["Carta igienica 12 rotoli"], 3.6, "Carta igienica"); assert.equal(r.value, 12); assert.equal(r.pricePerUnit, 0.3); });
});
describe("textClean", () => {
  it("capitalizzazione italiana", () => assert.equal(italianTitle("Panna Da Cucina UHT"), "Panna da cucina UHT"));
  it("ciliegine", () => assert.equal(italianTitle("Ciliegine Di Mozzarella"), "Ciliegine di mozzarella"));
  it("acronimi DOP/IGP/EVO/BIO", () => assert.equal(italianTitle("Grana Padano Dop Bio Evo Igp"), "Grana Padano DOP BIO EVO IGP"));
  it("brand deduplicato", () => assert.equal(displayTitle("Malga Paradiso - Panna Da Cucina UHT", "Malga Paradiso"), "Panna da cucina UHT"));
  it("brand catena deduplicato", () => assert.equal(displayTitle("Pam - Classica All'olio Extravergine", "Pam"), "Classica all'olio extravergine"));
  it("indirizzo deduplicato", () => assert.equal(cleanAddress("MD", "MD — Via Licata, Roma", "Roma"), "Via Licata"));
  it("storeLabel", () => assert.equal(storeLabel("Lidl", "Via Giuseppe Scalarini snc, Roma", "Roma"), "Lidl · Via Giuseppe Scalarini snc"));
  it("storeLabel senza indirizzo", () => assert.equal(storeLabel("Eurospin", "", "Roma"), "Eurospin"));
});
describe("categorizzazione espansa + fallback", () => {
  it("catalogo ~90 voci", () => assert.ok(ATOMIC_CATALOG.length >= 88, `voci: ${ATOMIC_CATALOG.length}`));
  it("tonno", () => assert.equal(categorize("Tonno all'olio di oliva 80g")?.atomic, "Tonno"));
  it("uova", () => assert.equal(categorize("Uova fresche 10 pz")?.atomic, "Uova"));
  it("biscotti", () => assert.equal(categorize("Biscotti frollini 700g")?.atomic, "Biscotti"));
  it("ammorbidente", () => assert.equal(categorize("Ammorbidente concentrato")?.macro, "Casa"));
  it("pannolini", () => assert.equal(categorize("Pannolini taglia 4")?.atomic, "Pannolini"));
  it("cibo animali", () => assert.equal(categorize("Crocchette gatto 1kg")?.atomic, "Cibo animali"));
  it("vino", () => assert.equal(categorize("Prosecco DOC 750ml")?.atomic, "Vino"));
  it("fallback macro Altro", () => assert.deepEqual(categorizeWithFallback("Specialità gastronomia del territorio"), { atomic: "Altro", macro: "Carne e Pesce" }));
  it("non alimentare -> null", () => assert.equal(categorizeWithFallback("Tappeto persiano"), null));
  it("latte non colpisce cioccolato", () => assert.notEqual(categorize("Cioccolato fondente 100g")?.atomic, "Latte"));
});
describe("ordinamento onesto", () => {
  const mk = (id: string, price: number, ppu: number, label: string, conf: Offer["unitConfidence"], disc = 0): Offer => ({
    id, atomic: "X", macro: "Dispensa", product: id, brand: "", format: "1 pz", quantityValue: 1, quantityUnit: "pz",
    price, pricePerUnit: ppu, pricePerUnitLabel: label, unitConfidence: conf, discountPct: disc,
    store: { id: "s", chain: "MD", name: "MD", address: "", city: "Roma", cap: "", lat: 41.9, lng: 12.5, distanceKm: 1 },
    validFrom: "2026-12-11", validTo: "2026-12-20", source: "promoqui",
  });
  it("verificati prima dei pezzi anche se pezzo costa meno", () => {
    const out = sortOffers([mk("pz", 0.5, 0.5, "€/pz", "piece"), mk("kg", 2, 4, "€/kg", "verified"), mk("amb", 0.95, 0.95, "€/pz", "ambiguous")], "best");
    assert.equal(out[0].id, "kg");
  });
  it("sconto %", () => {
    const out = sortOffers([mk("a", 1, 1, "€/pz", "piece", 10), mk("b", 2, 2, "€/pz", "piece", 40)], "discount");
    assert.equal(out[0].id, "b");
  });
});

describe("vision text volantino (peso + prezzo al kg)", () => {
  it("300 g al kg Euro 5,30 -> 300 g, non al kg", () => {
    const r = parseQuantityDetailed(["Formaggio 300 g al kg Euro 5,30"], 1.59, "Formaggio");
    assert.equal(r.value, 300); assert.equal(r.pricePerUnit, 5.3); assert.equal(r.confidence, "verified");
  });
  it("2 x 230 g al kg -> multipack", () => {
    const r = parseQuantityDetailed(["PASTA SFOGLIA 2 x 230 g al kg Euro 3,24"], 1.49, "Pasta sfoglia");
    assert.equal(r.value, 460); assert.equal(r.formatLabel, "2 × 230 g");
  });
  it("800 g al kg -> 800 g", () => {
    const r = parseQuantityDetailed(["GAMBERI 800 g al kg Euro 9,87"], 7.89, "Gamberi");
    assert.equal(r.value, 800); assert.equal(r.pricePerUnit, 9.87);
  });
});

describe("coerenza prezzo confezione / prezzo al kg (OCR reale)", () => {
  it("patate 0,69 al kg, rete 4 kg al pz 2,76", () => {
    const r = parseQuantityDetailed(["0,69 al kg PATATE GIALLE 4 kg al pz Euro 2,76"], 0.69, "Patate gialle");
    assert.equal(r.pricePerUnit, 0.69); assert.match(r.formatLabel, /4 kg/);
  });
  it("passata 700 g al kg Euro 0,99, prezzo 0,69", () => {
    const r = parseQuantityDetailed(["PASSATA 700 g al kg Euro 0,99"], 0.69, "Passata");
    assert.equal(r.value, 700); assert.equal(r.pricePerUnit, 0.99);
  });
  it("biscotti Kg1 / 11 KG / 1Kg -> 1 kg", () => {
    const r = parseQuantityDetailed(["BISCOTTI Kg1 SOLO 3.89 EURO 11 KG FORMATO CONVENIENZA 1Kg"], 3.89, "Biscotti");
    assert.equal(r.value, 1); assert.equal(r.unit, "kg"); assert.equal(r.pricePerUnit, 3.89);
  });
  it("peso invertito OCR g 700 al Kg € 1,13", () => {
    const r = parseQuantityDetailed(["PASSATA g 700 al Kg € 1,13"], 0.79, "Passata");
    assert.equal(r.value, 700); assert.equal(r.pricePerUnit, 1.13);
  });
});
