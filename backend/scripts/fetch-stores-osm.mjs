#!/usr/bin/env node
// Scarica i negozi REALI di Roma da OpenStreetMap (Overpass API, gratuita)
// e li salva in data/stores-roma.json (© OpenStreetMap contributors, ODbL).
// Uso: node backend/scripts/fetch-stores-osm.mjs
//
// Query: shop in supermarket|convenience|electronics|appliance|
// department_store nel bbox Roma (41.70,12.25)-(42.05,12.75). convenience/
// department_store servono per Carrefour Express, Pam Local, Panorama e
// simili; il rumore viene filtrato tenendo SOLO le catene note (brand/
// operator/name normalizzati). Elementi senza catena nota o senza
// coordinate vengono scartati: nessuna coordinata inventata.
// overpass-api.de a volte risponde 502 (capacity): retry con backoff.
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const outPath = join(repoRoot, "data", "stores-roma.json");

const BBOX = "41.70,12.25,42.05,12.75";
// Una query per tipo shop: più leggera per Overpass (la query unica con
// regex su 5 tipi ha preso 502 capacity il 2026-12-11) e fallimenti isolati.
const SHOP_TYPES = ["supermarket", "convenience", "electronics", "appliance", "department_store"];
const queryFor = (shop) => `[out:json][timeout:60];
(
  node["shop"="${shop}"](${BBOX});
  way["shop"="${shop}"](${BBOX});
  relation["shop"="${shop}"](${BBOX});
);
out center tags;`;

const USER_AGENT = "OfferteSupermercati/1.0 (progetto personale non commerciale; negozi Roma da OSM)";

// Normalizzazione brand OSM -> catena canonica.
// TENERE IN SYNC con normalizeChainName in backend/src/stores.ts.
export function normalizeChainName(raw) {
  if (typeof raw !== "string") return null;
  const t = ` ${raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9']+/g, " ").trim()} `;
  if (t.trim() === "") return null;
  const rules = [
    [/\bipercoop\b/, "Ipercoop"],
    [/\bpanorama\b/, "Panorama"],
    [/\beurospin\b/, "Eurospin"],
    [/\bcarrefour\b/, "Carrefour"],
    [/\bconad\b/, "Conad"],
    [/\bpenny\b/, "Penny"],
    [/\btigre\b/, "Tigre"],
    [/\bin'?s\b/, "In's"],
    [/\bdeco\b/, "Decò"],
    [/\btuodi\b/, "Tuodì"],
    [/\bdpiu\b/, "Dpiù"],
    [/\bcoop\b/, "Coop"],
    [/\besselunga\b/, "Esselunga"],
    [/\b(despar|eurospar|interspar)\b/, "Despar"],
    [/\bcrai\b/, "Crai"],
    [/\bfamila\b/, "Famila"],
    [/\bpewex\b/, "Pewex"],
    [/\bemisfero\b/, "Emisfero"],
    [/\bsigma\b/, "Sigma"],
    [/\bgala\b/, "Gala"],
    [/\bard\b/, "ARD Discount"],
    [/\bprix\b/, "Prix"],
    [/\blidl\b/, "Lidl"],
    [/\btodis\b/, "Todis"],
    [/\baldi\b/, "Aldi"],
    [/\bpam\b/, "Pam"],
    [/\bmd\b/, "MD"],
    [/\bunieuro\b/, "Unieuro"],
    [/\bmedia\s?world\b/, "MediaWorld"],
    [/\beuronics\b/, "Euronics"],
    [/\bexpert\b/, "Expert"],
    [/\btrony\b/, "Trony"],
    [/\bcomet\b/, "Comet"],
    [/\bgaer\b/, "Gaer"],
    [/^ bruno( euronics)? $/, "Bruno"],
  ];
  for (const [re, chain] of rules) if (re.test(t)) return chain;
  return null;
}

/** Elemento Overpass -> Store normalizzato, o null se da scartare. */
export function normalizeElement(el) {
  const tags = el.tags ?? {};
  const chain =
    normalizeChainName(tags.brand) ??
    normalizeChainName(tags.operator) ??
    normalizeChainName(tags.name);
  if (!chain) return null;
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
  return {
    id: `osm-${el.type}-${el.id}`,
    chain,
    name: tags.name ?? chain,
    address: street || tags["addr:full"] || "",
    city: tags["addr:city"] ?? "",
    cap: tags["addr:postcode"] ?? "",
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    estimated: false,
    source: "osm",
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOverpass(shop) {
  const waits = [5000, 15000, 30000]; // backoff crescente, max 4 tentativi
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) {
      const wait = waits[attempt - 1] + Math.floor(Math.random() * 2000);
      console.log(`  [${shop}] Retry ${attempt}/3 tra ${Math.round(wait / 1000)}s (${lastError})…`);
      await sleep(wait);
    }
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 120000);
      let res;
      try {
        res = await fetch("https://overpass-api.de/api/interpreter", {
          method: "POST",
          headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ data: queryFor(shop) }),
          signal: ctrl.signal,
        });
      } finally { clearTimeout(t); }
      if (res.ok) return await res.json();
      const body = (await res.text()).slice(0, 200).replace(/\s+/g, " ");
      lastError = `HTTP ${res.status}: ${body}`;
      if (![429, 502, 503, 504].includes(res.status)) throw new Error(lastError);
    } catch (e) {
      lastError = e.message;
      if (attempt === 3) throw e;
    }
  }
  throw new Error(`Overpass shop=${shop} non raggiungibile dopo 4 tentativi: ${lastError}`);
}

async function main() {
  console.log("Query Overpass (bbox Roma, una per tipo shop)…");
  const elements = [];
  const failedShopTypes = [];
  for (const shop of SHOP_TYPES) {
    try {
      const data = await fetchOverpass(shop);
      console.log(`  shop=${shop}: ${(data.elements ?? []).length} elementi`);
      elements.push(...(data.elements ?? []));
    } catch (e) {
      console.error(`  shop=${shop} FALLITA: ${e.message}`);
      failedShopTypes.push(shop);
    }
    await sleep(1000); // gentile con Overpass tra una query e l'altra
  }
  if (failedShopTypes.includes("supermarket")) {
    throw new Error("Query supermarket fallita: file NON scritto (sarebbe incompleto in modo grave). Riprovare più tardi.");
  }
  if (failedShopTypes.length) {
    console.error(`ATTENZIONE: tipi shop mancanti (${failedShopTypes.join(", ")}): file scritto ma incompleto, campo incomplete nel JSON.`);
  }
  const byOsmId = new Map();
  let skippedUnknown = 0;
  for (const el of elements) {
    const store = normalizeElement(el);
    if (!store) { skippedUnknown++; continue; }
    if (!byOsmId.has(store.id)) byOsmId.set(store.id, store);
  }
  // Dedup stesso negozio mappato due volte (node + way quasi coincidenti).
  const seenPlace = new Set();
  const stores = [];
  for (const s of byOsmId.values()) {
    const k = `${s.chain}|${s.lat.toFixed(4)}|${s.lng.toFixed(4)}`;
    if (seenPlace.has(k)) continue;
    seenPlace.add(k);
    stores.push(s);
  }
  stores.sort((a, b) => a.chain.localeCompare(b.chain) || a.name.localeCompare(b.name));

  const doc = {
    generatedAt: new Date().toISOString(),
    source: "OpenStreetMap via Overpass",
    attribution: "© OpenStreetMap contributors, ODbL",
    city: "Roma",
    ...(failedShopTypes.length ? { incomplete: failedShopTypes } : {}),
    stores,
  };
  mkdirSync(dirname(outPath), { recursive: true });
  const json = JSON.stringify(doc, null, 1);
  writeFileSync(outPath, json);

  const counts = {};
  for (const s of stores) counts[s.chain] = (counts[s.chain] ?? 0) + 1;
  console.log(`Elementi Overpass: ${elements.length}, scartati (catena non nota/senza coordinate): ${skippedUnknown}`);
  console.log(`Negozi salvati in data/stores-roma.json: ${stores.length} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB)`);
  for (const [chain, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${chain}: ${n}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
