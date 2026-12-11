import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseVolantino, parsePrice, parseStoreAddresses } from "../src/scraper/promoqui.js";
import { mapShopfullyOffer, shopfullyConfig } from "../src/providers/shopfully.js";

const html = `
<html><head><script type="application/ld+json">
{"@type":"Product","name":"Latte UHT Granarolo 1L","brand":{"name":"Granarolo"},
 "offers":{"price":0.99,"priceValidUntil":"2026-12-14","validFrom":"2026-12-08"}}
</script>
<script type="application/ld+json">{"@type":"WebPage","name":"Volantino Conad"}</script>
</head></html>`;

describe("parseVolantino (JSON-LD)", () => {
  it("estrae offerta con categoria atomica e €/L", () => {
    const out = parseVolantino(html, "Conad", "Roma", "https://www.promoqui.it/roma/conad-superstore");
    assert.equal(out.length, 1);
    assert.equal(out[0].atomic, "Latte");
    assert.equal(out[0].macro, "Latticini");
    assert.equal(out[0].price, 0.99);
    assert.equal(out[0].pricePerUnitLabel, "€/L");
    assert.equal(out[0].source, "promoqui");
  });
  it("html senza JSON-LD -> lista vuota, non crash", () => {
    assert.deepEqual(parseVolantino("<html></html>", "Conad", "Roma", "https://example.com"), []);
  });
  it("@graph + prezzo come stringa '€ 0,99'", () => {
    const h = `<script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Pasta Barilla 500g","offers":{"price":"€ 0,99","priceValidUntil":"2026-12-14"}}]}</script>`;
    const out = parseVolantino(h, "Conad", "Roma", "https://example.com");
    assert.equal(out.length, 1);
    assert.equal(out[0].atomic, "Pasta");
    assert.equal(out[0].price, 0.99);
  });
  it("__NEXT_DATA__ embedded viene parsato", () => {
    const h = `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"products":[{"name":"Latte UHT 1L","price":0.79}]}}}</script>`;
    const out = parseVolantino(h, "Coop", "Roma", "https://example.com");
    assert.equal(out.length, 1);
    assert.equal(out[0].atomic, "Latte");
  });
  it("__NEXT_DATA__ con gib ShopFully (title + settings.price)", () => {
    const h = `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"pageInfo":{"retailerHeroFlyer":{"start_date":"2026-12-01T00:00:00.000Z","end_date":"2026-12-31T00:00:00.000Z"},"retailerHeroFlyerGibs":[{"title":"Granarolo - Latte UHT 1L","settings":{"price":"€ 1.14","sale":"-25.97%","starting_price":{"digits":"1.54"},"brand":"Granarolo"}}]}}}}</script>`;
    const out = parseVolantino(h, "Conad", "Roma", "https://example.com");
    assert.equal(out.length, 1);
    assert.equal(out[0].atomic, "Latte");
    assert.equal(out[0].price, 1.14);
    assert.equal(out[0].oldPrice, 1.54);
    assert.equal(out[0].discountPct, 26);
    assert.equal(out[0].validFrom, "2026-12-01");
    assert.equal(out[0].validTo, "2026-12-31");
  });
  it("parsePrice accetta numeri e stringhe con €", () => {
    assert.equal(parsePrice(1.5), 1.5);
    assert.equal(parsePrice("€ 0,99"), 0.99);
    assert.equal(parsePrice("niente"), null);
  });
  it("parseStoreAddresses estrae gli indirizzi dei punti vendita", () => {
    const addrs = parseStoreAddresses("<p>Conad Superstore Via della Lega Lombarda 34, Roma</p>", "Roma");
    assert.ok(addrs.some((a) => a.includes("Lega Lombarda")));
  });
});

describe("ShopFully (livello 1)", () => {
  it("senza chiave il livello si salta esplicitamente", () => {
    delete process.env.SHOPFULLY_API_KEY;
    const c = shopfullyConfig();
    assert.equal(c.enabled, false);
    assert.match(c.reason ?? "", /SHOPFULLY_API_KEY/);
  });
  it("mapShopfullyOffer mappa un'offerta con prezzo", () => {
    const o = mapShopfullyOffer({ title: "Latte UHT 1L", price: 0.89, id: "1" }, "Conad", "Roma", "https://example.com");
    assert.ok(o);
    assert.equal(o!.atomic, "Latte");
    assert.equal(o!.pricePerUnitLabel, "€/L");
  });
  it("mapShopfullyOffer senza prezzo -> null (mai dati inventati)", () => {
    assert.equal(mapShopfullyOffer({ title: "Volantino Natale" }, "Conad", "Roma", "https://example.com"), null);
  });
});
