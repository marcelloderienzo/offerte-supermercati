import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseFlyerLinks, parseFlyerMeta, parseVolantinoDetailed, flyerValidity,
  fetchChainOffersDetailed, clearCache, type ChainResult,
} from "../src/scraper/promoqui.js";
import { normalizeChainName, nearestStore, attachRealStores } from "../src/stores.js";
import { categorize, categorizeWithFallback } from "../src/categorize.js";
import { parseQuantityDetailed } from "../src/quantityParser.js";
import { buildCoverage } from "../src/coverage.js";
import type { Offer, Store } from "../../shared/types.js";

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const nextData = (pageInfo: unknown) =>
  `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { pageInfo } } })}</script></body></html>`;
const gib = (title: string, price?: string, flyerId = 42) => ({
  title, flyer_id: flyerId,
  settings: { ...(price ? { price } : {}), shared_category: "" },
});

describe("parseFlyerLinks / parseFlyerMeta", () => {
  it("landing: link href + hero id + gib flyer_id, dedup, altre catene escluse", () => {
    const html = `<a href="/volantino/coop/222">a</a><a href="/volantino/coop/111">b</a>
      <a href="/volantino/lidl/999">altra catena</a>` + nextData({
      retailer: { name: "Coop" },
      retailerHeroFlyer: { id: 111, start_date: day(-1), end_date: day(5) },
      retailerHeroFlyerGibs: [gib("Latte UHT 1L", "€ 0.99", 333)],
    });
    const links = parseFlyerLinks(html, "Coop");
    assert.deepEqual(links.map((l) => l.id).sort((a, b) => a - b), [111, 222, 333]);
    assert.ok(links.every((l) => l.url === `https://www.promoqui.it/volantino/coop/${l.id}`));
  });

  it("alias Penny: penny-market e penny sono la stessa catena, dedup per id", () => {
    const html = `<a href="/volantino/penny-market/10">a</a><a href="/volantino/penny/10">b</a><a href="/volantino/penny/11">c</a>`;
    const links = parseFlyerLinks(html, "Penny");
    assert.deepEqual(links.map((l) => l.id).sort((a, b) => a - b), [10, 11]);
  });

  it("parseFlyerMeta da pageInfo.flyer (pagina volantino)", () => {
    const html = nextData({
      retailer: { name: "Lidl" },
      flyer: { id: 1770999, title: "Volantino Lidl", start_date: "2026-12-10T00:00:00.000Z", end_date: "2026-12-16T00:00:00.000Z" },
    });
    assert.deepEqual(parseFlyerMeta(html), {
      id: 1770999, title: "Volantino Lidl", validFrom: "2026-12-10", validTo: "2026-12-16", retailer: "Lidl",
    });
  });

  it("parseFlyerMeta fallback retailerHeroFlyer; assente -> null", () => {
    const html = nextData({ retailerHeroFlyer: { id: 5, start_date: day(0), end_date: day(6) } });
    assert.equal(parseFlyerMeta(html)?.id, 5);
    assert.equal(parseFlyerMeta("<html></html>"), null);
  });

  it("flyerValidity: scaduto / futuro oltre 7 giorni / attivo", () => {
    const meta = (from: string, to: string) => ({ id: 1, title: "", validFrom: from, validTo: to, retailer: "" });
    assert.equal(flyerValidity(meta(day(-10), day(-1))), "expired");
    assert.equal(flyerValidity(meta(day(8), day(14))), "future");
    assert.equal(flyerValidity(meta(day(3), day(9))), "active");
    assert.equal(flyerValidity(null), "unknown");
  });
});

describe("parseVolantinoDetailed (coverage scarti)", () => {
  it("conta raw e motivi: prezzoMancante, nonRiconosciuto, duplicato; date dal meta volantino", () => {
    // start_date "a caso" prima di pageInfo: NON deve essere usato.
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: { pageProps: { other: { start_date: "2020-01-01", end_date: "2020-01-02" }, pageInfo: {
        retailer: { name: "Coop" },
        flyer: { id: 42, title: "Volantino Coop", start_date: day(-1), end_date: day(5) },
        apiResources: { flyerGibsData: { flyerGibs: [
          gib("Latte UHT 1L", "€ 0.99"),
          gib("Pasta Barilla 500g"), // senza prezzo
          gib("Trapano a percussione 750W", "€ 49.99"), // fuori catalogo
          gib("Latte UHT 1L", "€ 0.99"), // duplicato
        ] } },
      } } },
    })}</script>`;
    const r = parseVolantinoDetailed(html, "Coop", "Roma", "https://www.promoqui.it/volantino/coop/42");
    assert.equal(r.raw, 3); // duplicato nella stessa pagina: conta una volta
    assert.equal(r.offers.length, 1);
    assert.equal(r.offers[0].validFrom, day(-1));
    assert.equal(r.offers[0].validTo, day(5));
    assert.equal(r.offers[0].store.estimated, true);
    assert.deepEqual(r.discarded, { nonRiconosciuto: 1, prezzoMancante: 1, duplicato: 0, volantinoScaduto: 0, altro: 0 });
    assert.equal(r.raw, r.offers.length + Object.values(r.discarded).reduce((a, b) => a + b, 0));
  });
});

describe("fetchChainOffersDetailed (fetch stubbato)", () => {
  it("landing + volantino attivo + volantino scaduto scartato, dedup incrociato", async () => {
    const landing = `<a href="/volantino/coop/200">attivo</a><a href="/volantino/coop/300">scaduto</a>` + nextData({
      retailer: { name: "Coop" },
      retailerHeroFlyer: { id: 200, start_date: day(-1), end_date: day(5) },
      retailerHeroFlyerGibs: [gib("Latte UHT 1L", "€ 0.99", 200)],
    });
    const active = nextData({
      retailer: { name: "Coop" },
      flyer: { id: 200, title: "Attivo", start_date: day(-1), end_date: day(5) },
      apiResources: { flyerGibsData: { flyerGibs: [
        gib("Latte UHT 1L", "€ 0.99"), // duplicato della landing
        gib("Pasta Barilla 500g", "€ 0.79"),
        gib("Olio extravergine di oliva 1L", "€ 5.99"),
      ] } },
    });
    const expired = nextData({
      retailer: { name: "Coop" },
      flyer: { id: 300, title: "Scaduto", start_date: day(-20), end_date: day(-10) },
      apiResources: { flyerGibsData: { flyerGibs: [gib("Riso Carnaroli 1kg", "€ 1.99")] } },
    });
    const pages: Record<string, string> = {
      "https://example.test/roma/coop": landing,
      "https://example.test/volantino/coop/200": active,
      "https://example.test/volantino/coop/300": expired,
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const body = pages[String(url)];
      return body
        ? { ok: true, status: 200, text: async () => body }
        : { ok: false, status: 404, text: async () => "not found" };
    }) as typeof fetch;
    try {
      clearCache();
      const r = await fetchChainOffersDetailed("Coop", "Roma", { enabled: true, baseUrl: "https://example.test", delayMs: 0 });
      assert.equal(r.error, undefined);
      assert.equal(r.offers.length, 3);
      assert.equal(r.flyersFound, 2);
      assert.equal(r.flyersFetched, 1);
      assert.equal(r.flyersExpired, 1);
      assert.equal(r.rawProducts, 5); // 1 landing + 3 attivo + 1 scaduto
      assert.equal(r.discarded, 2);
      assert.equal(r.reasons.duplicato, 1);
      assert.equal(r.reasons.volantinoScaduto, 1);
      assert.equal(r.status, "ok");
      assert.ok(r.lastOkAt);
      assert.ok(!r.offers.some((o) => o.product.includes("Riso"))); // scaduto mai caricato
    } finally {
      globalThis.fetch = originalFetch;
      clearCache();
    }
  });
});

const store = (id: string, chain: string, lat: number, lng: number): Store =>
  ({ id, chain, name: chain, address: "", city: "Roma", cap: "", lat, lng, estimated: false, source: "osm" });
const offer = (chain: string): Offer => ({
  id: "x", atomic: "Latte", macro: "Latticini", product: "Latte 1L", brand: "", format: "1 L",
  quantityValue: 1, quantityUnit: "l", price: 1, pricePerUnit: 1, pricePerUnitLabel: "€/L",
  store: { id: `${chain}-est`, chain, name: chain, address: "", city: "Roma", cap: "", lat: 41.9, lng: 12.49, estimated: true, source: "estimated" },
  validFrom: "", validTo: "", source: "promoqui",
});

describe("negozi OSM: normalizzazione, nearest, attach", () => {
  it("normalizeChainName: varianti insegna -> catena canonica", () => {
    assert.equal(normalizeChainName("EuroSpin"), "Eurospin");
    assert.equal(normalizeChainName("PAM"), "Pam");
    assert.equal(normalizeChainName("Pam Local"), "Pam");
    assert.equal(normalizeChainName("Panorama"), "Panorama");
    assert.equal(normalizeChainName("PENNY"), "Penny");
    assert.equal(normalizeChainName("Carrefour Market"), "Carrefour");
    assert.equal(normalizeChainName("Carrefour Express"), "Carrefour");
    assert.equal(normalizeChainName("Conad City"), "Conad");
    assert.equal(normalizeChainName("Conad Superstore"), "Conad");
    assert.equal(normalizeChainName("Tigre Amico"), "Tigre");
    assert.equal(normalizeChainName("In's Mercato"), "In's");
    assert.equal(normalizeChainName("Decò"), "Decò");
    assert.equal(normalizeChainName("Tuodì"), "Tuodì");
    assert.equal(normalizeChainName("Ipercoop"), "Ipercoop");
    assert.equal(normalizeChainName("MediaWorld"), "MediaWorld");
    assert.equal(normalizeChainName("Bruno"), "Bruno");
    assert.equal(normalizeChainName("Supermercato Bruno"), null); // nome comune, non brand
    assert.equal(normalizeChainName("Alimentari Da Mario"), null);
    assert.equal(normalizeChainName(undefined), null);
  });

  it("nearestStore + attachRealStores: reale OSM o stimato dichiarato", () => {
    const stores = [
      store("osm-1", "Conad", 42.0, 12.6), // lontano dal centro
      store("osm-2", "Conad", 41.905, 12.498), // vicino al centro Roma
      store("osm-3", "Lidl", 41.91, 12.5),
    ];
    assert.equal(nearestStore(stores, "Conad", 41.9028, 12.4964)?.id, "osm-2");
    assert.equal(nearestStore(stores, "Coop", 41.9028, 12.4964), null);
    const [conad, coop] = attachRealStores([offer("Conad"), offer("Coop")], stores);
    assert.equal(conad.store.id, "osm-2");
    assert.equal(conad.store.estimated, false);
    assert.equal(conad.store.source, "osm");
    assert.equal(coop.store.estimated, true); // nessun negozio OSM: stimato, dichiarato
  });
});

describe("elettronica: categorizzazione e quantità", () => {
  it("atomiche elettronica senza rompere gli alimentari/casa", () => {
    assert.equal(categorize("Samsung Smart TV 55 pollici 4K")?.atomic, "TV");
    assert.equal(categorize("Apple iPhone 16 smartphone 128GB")?.atomic, "Smartphone");
    assert.equal(categorize("Lavatrice 8 kg 1400 giri")?.atomic, "Lavatrice");
    assert.equal(categorize("Forno da incasso ventilato")?.macro, "Elettronica");
    assert.equal(categorize("Carta forno 8 metri")?.macro, "Casa");
    assert.equal(categorize("Lavastoviglie da incasso 14 coperti")?.atomic, "Lavastoviglie");
    assert.equal(categorize("Pastiglie lavastoviglie 30 pz")?.macro, "Casa");
    assert.equal(categorize("Macchina da caffè espresso 19 bar")?.atomic, "Piccoli elettrodomestici");
    assert.equal(categorize("Caffè macinato 250g")?.atomic, "Caffè");
    assert.equal(categorize("Friggitrice ad aria 5,5L")?.atomic, "Piccoli elettrodomestici");
    assert.equal(categorizeWithFallback("Grandi elettrodomestici in offerta")?.macro, "Elettronica");
  });

  it("quantity elettronica: pollici/GB/W/litri frigo, mai €/kg-L", () => {
    const tv = parseQuantityDetailed(['Samsung Smart TV 55" 4K OLED'], 499, 'Samsung Smart TV 55" 4K OLED');
    assert.equal(tv.formatLabel, '55" · 4K · OLED');
    assert.equal(tv.pricePerUnitLabel, "€/pz");
    assert.equal(tv.pricePerUnit, 499);
    assert.equal(tv.confidence, "piece");

    const nb = parseQuantityDetailed(["Notebook 16 GB RAM 512 GB SSD"], 699, "Notebook 16 GB RAM 512 GB SSD");
    assert.equal(nb.formatLabel, "16 GB · 512 GB");
    assert.equal(nb.pricePerUnitLabel, "€/pz");

    const lav = parseQuantityDetailed(["Lavatrice 8 kg 1400 giri Classe A"], 399, "Lavatrice 8 kg 1400 giri Classe A");
    assert.match(lav.formatLabel, /8 kg carico/);
    assert.equal(lav.pricePerUnitLabel, "€/pz"); // NON €/kg

    const frigo = parseQuantityDetailed(["Frigorifero combinato 320 L Classe D"], 549, "Frigorifero combinato 320 L Classe D");
    assert.match(frigo.formatLabel, /320 L/);
    assert.equal(frigo.pricePerUnitLabel, "€/pz"); // NON €/L

    // Alimentari invariati
    const latte = parseQuantityDetailed(["Latte UHT 1L"], 0.99, "Latte UHT 1L");
    assert.equal(latte.pricePerUnitLabel, "€/L");
    const pasta = parseQuantityDetailed(["Pasta Barilla 500g"], 0.79, "Pasta Barilla 500g");
    assert.equal(pasta.pricePerUnitLabel, "€/kg");
  });
});

describe("buildCoverage", () => {
  it("totali, percentuale, previous e delta per catena", () => {
    const chain = (partial: Partial<ChainResult>): ChainResult => ({
      chain: "Coop", sector: "supermercati", offers: 0, urlsTried: [],
      flyersFound: 0, flyersFetched: 0, flyersExpired: 0, rawProducts: 0, discarded: 0,
      reasons: { nonRiconosciuto: 0, prezzoMancante: 0, duplicato: 0, volantinoScaduto: 0, altro: 0 },
      status: "fallita", reason: "", lastOkAt: null, ...partial,
    });
    const perChain = [
      chain({ chain: "Coop", offers: 80, rawProducts: 100, discarded: 20, flyersFound: 3, flyersFetched: 2, status: "ok", reason: "ok", lastOkAt: "2026-12-11T10:00:00Z" }),
      chain({ chain: "Unieuro", sector: "elettronica", offers: 10, rawProducts: 40, discarded: 30, flyersFound: 1, flyersFetched: 1, status: "parziale", reason: "molti scarti" }),
      chain({ chain: "Aldi", offers: 0, rawProducts: 0, discarded: 0, status: "fallita", reason: "Nessun volantino attivo a Roma" }),
    ];
    const stores = [store("a", "Coop", 41.9, 12.49), store("b", "Coop", 41.91, 12.5), store("c", "Unieuro", 41.92, 12.51)];
    const prev = {
      count: 125, updatedAt: "2026-12-10T10:00:00Z",
      coverage: { byChain: [{ chain: "Coop", loaded: 50 }] } as never,
    };
    const cov = buildCoverage(perChain, stores, { city: "Roma", generatedAt: "2026-12-11T11:00:00Z", previousMeta: prev });
    assert.equal(cov.totals.discovered, 140);
    assert.equal(cov.totals.loaded, 90);
    assert.equal(cov.totals.discarded, 50);
    assert.equal(cov.totals.coveragePct, 64.3);
    assert.equal(cov.totals.chainsOk, 1);
    assert.equal(cov.totals.chainsPartial, 1);
    assert.equal(cov.totals.chainsFailed, 1);
    assert.equal(cov.totals.flyers, 3);
    assert.deepEqual(cov.previous, { loaded: 125, delta: -35, previousAt: "2026-12-10T10:00:00Z" });
    const coop = cov.byChain.find((c) => c.chain === "Coop")!;
    assert.equal(coop.stores, 2);
    assert.equal(coop.previousLoaded, 50);
    assert.equal(coop.delta, 30);
    const unieuro = cov.byChain.find((c) => c.chain === "Unieuro")!;
    assert.equal(unieuro.sector, "elettronica");
    assert.equal(unieuro.previousLoaded, null); // non nel precedente: null, non inventato
    assert.equal(unieuro.delta, null);
  });
});
