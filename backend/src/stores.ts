// ============================================================================
// NEGOZI REALI DA OPENSTREETMAP (Fase 2).
// ----------------------------------------------------------------------------
// PromoQui dà prezzi e volantini ma NON le coordinate dei punti vendita:
// prima le offerte avevano un punto stimato vicino al centro città
// (estimated:true). Ora data/stores-roma.json (generato da
// backend/scripts/fetch-stores-osm.mjs via Overpass, © OpenStreetMap
// contributors, ODbL) contiene i negozi reali con coordinate OSM.
// attachRealStores() sostituisce lo store di ogni offerta con il negozio
// reale della stessa catena più vicino al centro Roma; se la catena non ha
// negozi OSM, resta il punto stimato marcato estimated:true (mai spacciato
// per reale). Nessuna coordinata viene inventata qui.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { haversineKm } from "./categorize.js";
import { CHAIN_SLUGS, CITY_CENTERS } from "./scraper/promoqui.js";
import type { Offer, Store } from "../../shared/types.js";

/** Catene note (stesse chiavi di CHAIN_SLUGS, incluse Tuodì/Aldi che su
 *  PromoQui Roma non hanno volantino ma su OSM hanno negozi veri). */
export const KNOWN_CHAINS: string[] = Object.keys(CHAIN_SLUGS);

const stripAccents = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Normalizza brand/operator/name OSM -> nome catena canonico, o null se la
 * catena non è tra quelle note (elemento scartato, mai indovinato).
 * L'ordine conta: Ipercoop prima di Coop, Panorama prima di Pam.
 * TENERE IN SYNC con la copia in backend/scripts/fetch-stores-osm.mjs.
 */
export function normalizeChainName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = ` ${stripAccents(raw.toLowerCase()).replace(/[^a-z0-9']+/g, " ").trim()} `;
  if (t.trim() === "") return null;
  const rules: [RegExp, string][] = [
    [/\bipercoop\b/, "Ipercoop"],
    [/\bpanorama\b/, "Panorama"],
    [/\beurospin\b/, "Eurospin"],
    [/\bcarrefour\b/, "Carrefour"], // Market / Express / Ipermercati -> Carrefour
    [/\bconad\b/, "Conad"], // City / Superstore -> Conad
    [/\bpenny\b/, "Penny"],
    [/\btigre\b/, "Tigre"], // Tigre Amico -> Tigre
    [/\bin'?s\b/, "In's"], // In's Mercato -> In's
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
    [/\bpam\b/, "Pam"], // PAM / Pam Local -> Pam (dopo Panorama)
    [/\bmd\b/, "MD"],
    // Elettronica (Fase 2). Satur escluso: fai-da-te/casa, non categorizzabile.
    [/\bunieuro\b/, "Unieuro"],
    [/\bmedia\s?world\b/, "MediaWorld"],
    [/\beuronics\b/, "Euronics"],
    [/\bexpert\b/, "Expert"],
    [/\btrony\b/, "Trony"],
    [/\bcomet\b/, "Comet"],
    [/\bgaer\b/, "Gaer"],
    [/^ bruno( euronics)? $/, "Bruno"], // solo brand esatto: "Bruno" è anche un nome comune
  ];
  for (const [re, chain] of rules) if (re.test(t)) return chain;
  return null;
}

function findStoresFile(): string | null {
  // Robusto da sorgente (backend/src) e da dist (backend/dist/backend/src):
  // risale finché non trova data/stores-roma.json nella root del repo.
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const p = join(dir, "data", "stores-roma.json");
    if (existsSync(p)) return p;
    dir = join(dir, "..");
  }
  return null;
}

/** Carica i negozi OSM da data/stores-roma.json. File assente/rotto -> []
 *  (le offerte restano col punto stimato dichiarato, nessun crash). */
export function loadStores(filePath?: string): Store[] {
  const p = filePath ?? findStoresFile();
  if (!p || !existsSync(p)) return [];
  try {
    const doc = JSON.parse(readFileSync(p, "utf-8")) as { stores?: unknown } | unknown[];
    const list = Array.isArray(doc) ? doc : doc.stores;
    if (!Array.isArray(list)) return [];
    const out: Store[] = [];
    for (const s of list as Record<string, unknown>[]) {
      const lat = Number(s.lat);
      const lng = Number(s.lng);
      if (!s.chain || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      out.push({
        id: String(s.id ?? `osm-${s.chain}-${lat}-${lng}`),
        chain: String(s.chain),
        name: String(s.name ?? s.chain),
        address: String(s.address ?? ""),
        city: String(s.city ?? ""),
        cap: String(s.cap ?? ""),
        lat,
        lng,
        estimated: false,
        source: "osm",
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Negozio reale della catena più vicino al punto dato, o null. */
export function nearestStore(stores: Store[], chain: string, lat: number, lng: number): Store | null {
  let best: Store | null = null;
  let bestKm = Infinity;
  for (const s of stores) {
    if (s.chain.toLowerCase() !== chain.toLowerCase()) continue;
    const d = haversineKm(lat, lng, s.lat, s.lng);
    if (d < bestKm) { bestKm = d; best = s; }
  }
  return best ? { ...best, distanceKm: Math.round(bestKm * 10) / 10 } : null;
}

/**
 * Sostituisce offer.store col negozio OSM reale della catena più vicino al
 * centro città. Se la catena non ha negozi OSM, lo store esistente resta ma
 * viene marcato estimated:true (punto stimato, dichiarato).
 * Offerte con store già reale da altra fonte (estimated:false + source
 * esplicita non "estimated", es. ShopFully) non vengono toccate.
 */
export function attachRealStores(
  offers: Offer[],
  stores: Store[],
  center: { lat: number; lng: number } = CITY_CENTERS.roma,
): Offer[] {
  const cache = new Map<string, Store | null>();
  return offers.map((o) => {
    if (o.store.estimated === false && o.store.source && o.store.source !== "estimated") return o;
    const chain = o.store.chain;
    if (!cache.has(chain)) cache.set(chain, nearestStore(stores, chain, center.lat, center.lng));
    const real = cache.get(chain);
    if (real) return { ...o, store: { ...real, estimated: false, source: "osm" } };
    return { ...o, store: { ...o.store, estimated: true, source: o.store.source ?? "estimated" } };
  });
}
