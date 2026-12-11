// ============================================================================
// LIVELLO 2 — PROMOQUI PUBBLICO (quello che funziona OGGI, senza chiavi).
// ----------------------------------------------------------------------------
// Perché PromoQui "ci riesce": è ShopFully e riceve i volantini direttamente
// dai retailer. Noi NON abbiamo quel feed: leggiamo le pagine pubbliche che
// PromoQui stesso espone (stesso sito che chiunque apre nel browser) e
// parsiamo i dati strutturati che quelle pagine già contengono
// (__NEXT_DATA__ / JSON-LD). È lettura di pagine pubbliche lato server, con
// UA onesto, timeout e ritardi educati (>=600 ms) — NON evasione anti-bot:
// niente CAPTCHA bypass, niente headless stealth, niente proxy rotanti. Se
// PromoQui blocca o cambia markup, il modulo ritorna un errore esplicito per
// catena (mai dati finti) e il server resta sul fallback demo dichiarato.
//
// Fase 2 — VOLANTINI: la landing /<citta>/<slug> da sola mostra solo i gib
// "hero" (e per Coop zero!): i prodotti veri stanno nelle pagine volantino
// /volantino/<slug>/<id> (fino a ~50 gib ciascuna). Per ogni catena:
//   1. landing dal primo alias utile (CHAIN_ALIASES);
//   2. scoperta volantini da link href + retailerHeroFlyer.id + gib flyer_id;
//   3. download max 6 volantini (id più recenti prima), scarto scaduti e
//      troppo futuri (validFrom > oggi+7), dedup prodotto+prezzo+validTo.
// Coordinate: PromoQui non espone lat/lng dei negozi — qui lo store è un
// punto stimato vicino al centro città (estimated:true); providers/index lo
// sostituisce col negozio OSM reale più vicino (vedi src/stores.ts).
// ============================================================================
import { categorizeWithFallback } from "../categorize.js";
import { parseQuantityDetailed } from "../quantityParser.js";
import { displayTitle, cleanBrand, cleanAddress } from "../textClean.js";
import type { DiscardReasons, Offer, Store } from "../../../shared/types.js";

export interface ScraperConfig {
  enabled: boolean;
  baseUrl?: string;
  userAgent?: string;
  timeoutMs?: number;
  delayMs?: number; // ritardo educato tra richieste
  cacheTtlMs?: number;
}

const DEFAULT_CONFIG: Required<ScraperConfig> = {
  enabled: process.env.PROMOQUI_ENABLED !== "false", // default: prova il reale; PROMOQUI_ENABLED=false = solo demo
  baseUrl: "https://www.promoqui.it",
  userAgent: "OfferteSupermercati/1.0 (contatto: progetto personale, uso non commerciale)",
  timeoutMs: 10000,
  delayMs: 600,
  cacheTtlMs: 60 * 60 * 1000, // 1 ora
};

// Catene mappate su slug PromoQui Roma (verificati 2026-12-11: retailer
// presente in __NEXT_DATA__). Tuodì: nessuno slug valido (retailer undefined)
// e Aldi: retailer presente ma nessun volantino Roma — restano in lista così
// la coverage li riporta come falliti con prova, non spariscono in silenzio.
// Satur escluso: fai-da-te/casa, prodotti non categorizzabili nel catalogo.
export const CHAIN_SLUGS: Record<string, string> = {
  Conad: "conad-superstore",
  Coop: "coop",
  Carrefour: "carrefour",
  Lidl: "lidl",
  Eurospin: "eurospin",
  MD: "md",
  Penny: "penny-market",
  Pam: "pam",
  Tigre: "tigre",
  Todis: "todis",
  "Tuodì": "tuodi",
  Aldi: "aldi",
  // Supermercati aggiunti Fase 2
  Esselunga: "esselunga",
  Despar: "despar",
  Crai: "crai",
  Famila: "famila",
  "Decò": "deco",
  Pewex: "pewex",
  Emisfero: "emisfero",
  "In's": "in-s",
  Panorama: "panorama",
  Sigma: "sigma",
  "Dpiù": "dpiu",
  Gala: "gala",
  "ARD Discount": "ard-discount",
  Prix: "prix",
  Ipercoop: "ipercoop",
  // Elettronica (Fase 2)
  Unieuro: "unieuro",
  MediaWorld: "mediaworld",
  Euronics: "euronics",
  Expert: "expert",
  Trony: "trony",
  Comet: "comet",
  Bruno: "bruno",
  Gaer: "gaer",
};

export const ELECTRONICS_CHAINS = new Set([
  "Unieuro", "MediaWorld", "Euronics", "Expert", "Trony", "Comet", "Bruno", "Gaer",
]);

export function sectorOf(chain: string): "supermercati" | "elettronica" {
  return ELECTRONICS_CHAINS.has(chain) ? "elettronica" : "supermercati";
}

/** Slug landing alternativi da provare in ordine (primo utile vince).
 *  Servono anche a riconoscere i link /volantino/<slug>/<id> della catena. */
export const CHAIN_ALIASES: Record<string, string[]> = {
  Conad: ["conad-superstore", "conad", "conad-city"],
  Carrefour: ["carrefour", "carrefour-ipermercati", "carrefour-market", "carrefour-express"],
  Penny: ["penny-market", "penny"],
  Coop: ["coop"],
};

export function aliasesOf(chain: string): string[] {
  return CHAIN_ALIASES[chain] ?? (CHAIN_SLUGS[chain] ? [CHAIN_SLUGS[chain]] : []);
}

// Centro città di fallback per le coordinate approssimate (Roma di default).
export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  roma: { lat: 41.9028, lng: 12.4964 },
};

const cache = new Map<string, { at: number; result: ChainFetchResult }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PromoQuiError extends Error {
  constructor(message: string, public readonly status?: number) { super(message); this.name = "PromoQuiError"; }
}

export function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const n = Number(raw.replace(/[€\s]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

/** Chiave dedup prodotto: minuscolo, senza accenti/punteggiatura. */
export function normalizeProductKey(name: string): string {
  return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// __NEXT_DATA__: estrazione, pageInfo, meta volantino, link volantini
// ---------------------------------------------------------------------------

export function extractNextData(html: string): unknown | null {
  const m = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function findPageInfo(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 8 || !node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  if (o.pageInfo && typeof o.pageInfo === "object") return o.pageInfo as Record<string, unknown>;
  if (o.flyer || o.retailerHeroFlyer) return o;
  for (const v of Object.values(o)) {
    const found = findPageInfo(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export interface FlyerMeta {
  id: number | null;
  title: string;
  validFrom: string; // ISO date o ""
  validTo: string;
  retailer: string;
}

/** Meta del volantino da pageInfo.flyer (pagina volantino) o
 *  pageInfo.retailerHeroFlyer (landing). Null se assenti entrambi. */
export function parseFlyerMeta(html: string): FlyerMeta | null {
  const data = extractNextData(html);
  if (!data) return null;
  const pageInfo = findPageInfo(data);
  if (!pageInfo) return null;
  const flyer = (pageInfo.flyer ?? pageInfo.retailerHeroFlyer) as Record<string, unknown> | undefined;
  if (!flyer || typeof flyer !== "object") return null;
  const retailer = (pageInfo.retailer ?? flyer.retailer) as Record<string, unknown> | undefined;
  const date = (v: unknown) => (typeof v === "string" ? v.slice(0, 10) : "");
  return {
    id: Number.isFinite(Number(flyer.id)) && flyer.id != null ? Number(flyer.id) : null,
    title: String(flyer.title ?? ""),
    validFrom: date(flyer.start_date ?? flyer.startDate ?? flyer.validFrom),
    validTo: date(flyer.end_date ?? flyer.endDate ?? flyer.validTo),
    retailer: String(retailer?.name ?? ""),
  };
}

export interface FlyerLink { slug: string; id: number; url: string }

/** Scopre i volantini di una catena da una pagina landing: link href
 *  /volantino/<alias>/<id>, retailerHeroFlyer.id e flyer_id dei gib.
 *  Dedup per id (lo stesso volantino via slug diversi conta una volta). */
export function parseFlyerLinks(html: string, chain: string): FlyerLink[] {
  const aliases = new Set(aliasesOf(chain));
  const primary = CHAIN_SLUGS[chain] ?? [...aliases][0] ?? "";
  const byId = new Map<number, FlyerLink>();
  const add = (slug: string, id: number) => {
    if (!slug || !Number.isFinite(id) || id <= 0 || byId.has(id)) return;
    byId.set(id, { slug, id, url: `https://www.promoqui.it/volantino/${slug}/${id}` });
  };
  const data = extractNextData(html);
  // 1) Hero flyer PRIMO: è il volantino principale attivo (gli id più alti
  //    possono essere anteprime future o cataloghi senza prodotti, es. Conad).
  if (data) {
    const pageInfo = findPageInfo(data);
    const hero = pageInfo?.retailerHeroFlyer as Record<string, unknown> | undefined;
    if (hero?.id != null) add(primary, Number(hero.id));
  }
  // 2) Link href (anche con \/ escapati dentro JSON embedded)
  const unescaped = html.replace(/\\\//g, "/");
  for (const m of unescaped.matchAll(/\/volantino\/([a-z0-9-]+)\/(\d+)/gi)) {
    if (aliases.has(m[1].toLowerCase())) add(m[1].toLowerCase(), Number(m[2]));
  }
  // 3) flyer_id dei gib in tutto __NEXT_DATA__ (Penny: gib fuori da pageInfo).
  //    Solo oggetti-gib veri (title + settings.price): gli oggetti-volantino
  //    crossell di altre catene non hanno settings.price e restano fuori.
  if (data) {
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (node && typeof node === "object") {
        const o = node as Record<string, unknown>;
        const settings = o.settings as Record<string, unknown> | undefined;
        if (typeof o.title === "string" && settings && typeof settings.price === "string" && o.flyer_id != null) {
          add(primary, Number(o.flyer_id));
        }
        for (const v of Object.values(o)) walk(v);
      }
    };
    walk(data);
  }
  return [...byId.values()];
}

const isoDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

/** Stato di validità di un volantino rispetto a oggi. */
export function flyerValidity(meta: FlyerMeta | null, today = isoDay()): "active" | "expired" | "future" | "unknown" {
  if (!meta || (!meta.validFrom && !meta.validTo)) return "unknown";
  if (meta.validTo && meta.validTo < today) return "expired";
  const limit = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
  if (meta.validFrom && meta.validFrom > limit) return "future";
  return "active";
}

// ---------------------------------------------------------------------------
// Parsing offerte (gib + JSON-LD) con conteggio scarti per la coverage
// ---------------------------------------------------------------------------

/** Solo campi grezzi utili per peso/formato: titolo, descrizione, OCR del
 *  volantino (google_vision_text: "300 g al kg Euro 5,30"), categoria condivisa.
 *  Niente numeri di layout/id/url che creerebbero pesi falsi. */
const RAW_KEYS = /^(title|name|description|google_vision_text|shared_category|variant_label|format|weight|quantity|subtitle|details|brand|unit|size)$/i;
function rawStrings(node: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 4 || out.length > 40) return out;
  if (Array.isArray(node)) { for (const v of node) rawStrings(v, out, depth + 1); return out; }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (RAW_KEYS.test(k) && typeof v === "string" && v.length < 500) out.push(v);
      else if (v && typeof v === "object") rawStrings(v, out, depth + 1);
    }
  }
  return out;
}

/** Estrae indirizzi "Via ..., Roma" dalla pagina (punti vendita elencati). */
export function parseStoreAddresses(html: string, city: string): string[] {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const re = new RegExp(`((?:Via|Viale|Piazza|Largo|Corso|Via della|Via delle)\\s[^,]{3,60}?,\\s*${city})`, "gi");
  const out: string[] = [];
  for (const m of text.matchAll(re)) {
    const a = m[1].trim();
    if (!out.includes(a)) out.push(a);
  }
  return out.slice(0, 12);
}

function jitter(lat: number, lng: number, seed: string): { lat: number; lng: number } {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 100000;
  const dLat = (((h % 100) / 100) - 0.5) * 0.06; // ±~3,3 km
  const dLng = ((((h >> 3) % 100) / 100) - 0.5) * 0.08; // ±~3 km
  return { lat: Math.round((lat + dLat) * 10000) / 10000, lng: Math.round((lng + dLng) * 10000) / 10000 };
}

type DiscardReason = keyof DiscardReasons;
const emptyReasons = (): DiscardReasons =>
  ({ nonRiconosciuto: 0, prezzoMancante: 0, duplicato: 0, volantinoScaduto: 0, altro: 0 });
function addReasons(into: DiscardReasons, from: DiscardReasons) {
  for (const k of Object.keys(into) as DiscardReason[]) into[k] += from[k];
}

function estimatedStore(chain: string, city: string, idx: number, address = "", lat = 0, lng = 0): Store {
  return {
    id: `${chain}-${city}-${idx}`, chain, name: chain, address, city, cap: "",
    lat, lng, estimated: true, source: "estimated",
  };
}

function offerFromItem(item: Record<string, unknown>, chain: string, city: string, sourceUrl: string, idx: number, stores: Store[]): { offer: Offer | null; reason?: DiscardReason } {
  const graphName = (item.itemOffered ?? {}) as Record<string, unknown>;
  const name: string | undefined = (item.name as string) ?? (graphName.name as string);
  const offersRaw = item.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
  const offerObj = Array.isArray(offersRaw) ? offersRaw[0] : offersRaw;
  const price = parsePrice(offerObj?.price ?? item.price);
  if (!name) return { offer: null, reason: "altro" };
  if (price === null) return { offer: null, reason: "prezzoMancante" };
  const cat = categorizeWithFallback(name);
  if (!cat) return { offer: null, reason: "nonRiconosciuto" };
  const brand = cleanBrand(String(((item.brand as Record<string, unknown>)?.name as string) ?? (item.brand as string) ?? ""));
  const raw = rawStrings(item).join(" · ");
  const qty = parseQuantityDetailed([String(offerObj?.description ?? item.description ?? ""), name, raw], price, name);
  const oldPrice = parsePrice(offerObj?.listPrice ?? (offerObj as Record<string, unknown> | undefined)?.highPrice);
  const store = stores.length ? stores[idx % stores.length] : estimatedStore(chain, city, 0);
  return {
    offer: {
      id: `pq-${chain}-${idx}`,
      atomic: cat.atomic, macro: cat.macro, product: name,
      displayTitle: displayTitle(name, brand), brand,
      format: qty.formatLabel, quantityValue: qty.value, quantityUnit: qty.unit, price, unitConfidence: qty.confidence,
      ...(oldPrice && oldPrice > price ? { oldPrice, discountPct: Math.round((1 - price / oldPrice) * 100) } : {}),
      pricePerUnit: qty.pricePerUnit, pricePerUnitLabel: qty.pricePerUnitLabel,
      store,
      validFrom: String(offerObj?.validFrom ?? item.validFrom ?? "").slice(0, 10),
      validTo: String(offerObj?.priceValidUntil ?? offerObj?.validThrough ?? item.validTo ?? "").slice(0, 10),
      source: "promoqui", sourceUrl,
    },
  };
}

/** Visita ricorsiva di un JSON qualsiasi: raccoglie oggetti con nome+prezzo. */
function walkJson(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) { for (const v of node) walkJson(v, out); return; }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (typeof o.name === "string" && (o.offers !== undefined || o.price !== undefined)) out.push(o);
    for (const v of Object.values(o)) walkJson(v, out);
  }
}

/**
 * Oggetti "gib" di ShopFully/PromoQui dentro __NEXT_DATA__:
 * { title, settings: { price: "€ 11.40", sale: "-25.97%",
 *   starting_price: { digits: "15.40" }, brand: ... }, flyer_id }
 * Sono i prodotti del volantino (retailerHeroFlyerGibs,
 * apiResources.flyerGibsData.flyerGibs, topOffers). Raccogliamo anche i gib
 * SENZA prezzo: servono alla coverage (motivo prezzoMancante).
 */
function walkGibs(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) { for (const v of node) walkGibs(v, out); return; }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const settings = o.settings as Record<string, unknown> | undefined;
    // Discriminante prodotto vs oggetto-volantino (che ha anch'esso
    // title+settings ma retailer_id/start_date, es. crossellFlyers):
    // il gib prodotto ha flyer_id oppure settings.price.
    if (typeof o.title === "string" && o.title.trim() && settings && typeof settings === "object"
      && (o.flyer_id != null || settings.price !== undefined)) out.push(o);
    for (const v of Object.values(o)) walkGibs(v, out);
  }
}

function offerFromGib(gib: Record<string, unknown>, chain: string, city: string, sourceUrl: string, idx: number, stores: Store[], validFrom: string, validTo: string): { offer: Offer | null; reason?: DiscardReason } {
  const name = String(gib.title ?? "");
  const settings = (gib.settings ?? {}) as Record<string, unknown>;
  const price = parsePrice(settings.price);
  if (!name) return { offer: null, reason: "altro" };
  if (price === null) return { offer: null, reason: "prezzoMancante" };
  // productCategoryName del gib (es. "Aspirapolvere", "Mozzarella") aiuta
  // quando il titolo è solo marca+modello; la priorità prodotto-testa
  // protegge dai conflitti col titolo.
  const cat = categorizeWithFallback(`${name} ${String(settings.shared_category ?? "")} ${String(gib.productCategoryName ?? "")}`);
  if (!cat) return { offer: null, reason: "nonRiconosciuto" }; // fuori catalogo: scartato, non inventato
  const brandRaw = settings.brand as Record<string, unknown> | string | undefined;
  const brand = cleanBrand(typeof brandRaw === "string" ? brandRaw : String((brandRaw?.name as string) ?? (gib.brand as string) ?? ""));
  const raw = rawStrings(gib).join(" · ");
  const qty = parseQuantityDetailed([name, raw], price, name);
  const starting = (settings.starting_price ?? {}) as Record<string, unknown>;
  const oldPrice = parsePrice(starting.digits);
  const store = stores.length ? stores[idx % stores.length] : estimatedStore(chain, city, 0);
  return {
    offer: {
      id: `pq-${chain}-${idx}`,
      atomic: cat.atomic, macro: cat.macro, product: name,
      displayTitle: displayTitle(name, brand), brand,
      format: qty.formatLabel, quantityValue: qty.value, quantityUnit: qty.unit, price, unitConfidence: qty.confidence,
      ...(oldPrice && oldPrice > price ? { oldPrice, discountPct: Math.round((1 - price / oldPrice) * 100) } : {}),
      pricePerUnit: qty.pricePerUnit, pricePerUnitLabel: qty.pricePerUnitLabel,
      store, validFrom, validTo, source: "promoqui", sourceUrl,
    },
  };
}

export interface ParseDetailed {
  offers: Offer[];
  raw: number; // gib/item con titolo visti, prima di categorizzazione/dedup
  discarded: DiscardReasons; // raw = offers.length + somma(discarded)
}

/** Estrae offerte da JSON-LD (anche @graph), __NEXT_DATA__ e JSON embedded,
 *  contando gli scarti per motivo (coverage). Validità gib dal meta del
 *  volantino (pageInfo.flyer / retailerHeroFlyer), non dal primo start_date
 *  trovato a caso nella pagina. Cap 200 offerte per pagina. */
export function parseVolantinoDetailed(html: string, chain: string, city: string, sourceUrl: string): ParseDetailed {
  const center = CITY_CENTERS[city.toLowerCase()] ?? { lat: 41.9028, lng: 12.4964 };
  const addresses = parseStoreAddresses(html, city);
  const stores: Store[] = addresses.map((address, i) => {
    const c = jitter(center.lat, center.lng, `${chain}-${address}`);
    return estimatedStore(chain, city, i, cleanAddress(chain, address, city), c.lat, c.lng);
  });
  if (stores.length === 0) {
    // La pagina non elenca indirizzi: punto stimato vicino al centro città,
    // MAI lat/lng 0. Verrà sostituito dal negozio OSM reale se esiste.
    const c = jitter(center.lat, center.lng, `${chain}-default`);
    stores.push(estimatedStore(chain, city, 0, "", c.lat, c.lng));
  }
  const offers: Offer[] = [];
  const discarded = emptyReasons();
  let raw = 0;
  const seen = new Set<string>();
  // Lo stesso gib è ripetuto in più sezioni della pagina (flyerGibs,
  // topOffers, hero...): per la coverage conta UNA volta per pagina,
  // altrimenti "discovered" sarebbe gonfiato dalla ripetizione JSON.
  // I duplicati tra pagine diverse (landing vs volantino) restano
  // conteggiati come duplicato nel merge di fetchChainOffersDetailed.
  const seenRaw = new Set<string>();
  const isRawDuplicate = (name: string, priceRaw: unknown) => {
    const k = `${normalizeProductKey(name)}|${String(priceRaw ?? "")}`;
    if (seenRaw.has(k)) return true;
    seenRaw.add(k);
    return false;
  };
  const accept = (o: Offer | null, reason?: DiscardReason) => {
    if (!o) { discarded[reason ?? "altro"]++; return; }
    const key = `${normalizeProductKey(o.product)}|${o.price}|${o.validTo}`;
    if (seen.has(key)) { discarded.duplicato++; return; }
    if (offers.length >= 200) { discarded.altro++; return; }
    seen.add(key); offers.push(o);
  };
  const pushItem = (item: Record<string, unknown>) => {
    const name = (item.name as string) ?? ((item.itemOffered as Record<string, unknown>)?.name as string);
    if (!name) return; // non è un prodotto: non conta nel raw
    const offersRaw = item.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
    const priceRaw = (Array.isArray(offersRaw) ? offersRaw[0] : offersRaw)?.price ?? item.price;
    if (isRawDuplicate(name, priceRaw)) return;
    raw++;
    const r = offerFromItem(item, chain, city, sourceUrl, offers.length, stores);
    accept(r.offer, r.reason);
  };

  // 1) JSON-LD
  const ldBlocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const [, jsonText] of ldBlocks) {
    try {
      const data = JSON.parse(jsonText);
      const items: unknown[] = [];
      const collect = (d: unknown) => {
        if (Array.isArray(d)) d.forEach(collect);
        else if (d && typeof d === "object") {
          const o = d as Record<string, unknown>;
          if (Array.isArray(o["@graph"])) o["@graph"].forEach(collect);
          else items.push(d);
        }
      };
      collect(data);
      for (const it of items) {
        const o = it as Record<string, unknown>;
        if (o.offers !== undefined || o.price !== undefined || o["@type"] === "Product") pushItem(o);
      }
    } catch { /* blocco non valido: si salta */ }
  }
  // 2) __NEXT_DATA__ (gib del volantino + fallback generico nome+prezzo)
  const data = extractNextData(html);
  if (data) {
    const meta = parseFlyerMeta(html);
    const validFrom = meta?.validFrom ?? "";
    const validTo = meta?.validTo ?? "";
    const gibs: Record<string, unknown>[] = [];
    walkGibs(data, gibs);
    for (const gib of gibs) {
      if (isRawDuplicate(String(gib.title ?? ""), (gib.settings as Record<string, unknown>)?.price)) continue;
      raw++;
      const r = offerFromGib(gib, chain, city, sourceUrl, offers.length, stores, validFrom, validTo);
      accept(r.offer, r.reason);
    }
    const found: Record<string, unknown>[] = [];
    walkJson(data, found);
    found.forEach(pushItem);
  }
  // 3) Altri JSON embedded con "price" (solo se non abbiamo visto nulla)
  if (raw === 0) {
    for (const m of html.matchAll(/\{[^{}]*"price"\s*:\s*["']?[\d.,]+[^{}]*\}/g)) {
      try { pushItem(JSON.parse(m[0])); } catch { /* ignora */ }
    }
  }
  return { offers, raw, discarded };
}

export function parseVolantino(html: string, chain: string, city: string, sourceUrl: string): Offer[] {
  return parseVolantinoDetailed(html, chain, city, sourceUrl).offers;
}

// ---------------------------------------------------------------------------
// Fetch per catena: landing (alias) + volantini attivi
// ---------------------------------------------------------------------------

async function fetchText(url: string, cfg: Required<ScraperConfig>): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": cfg.userAgent, Accept: "text/html,application/json" },
    });
    if (!res.ok) throw new PromoQuiError(`PromoQui ha risposto ${res.status} per ${url}`, res.status);
    return await res.text();
  } catch (e) {
    if (e instanceof PromoQuiError) throw e;
    throw new PromoQuiError(`Fetch PromoQui fallito (${url}): ${(e as Error).message}`);
  } finally { clearTimeout(t); }
}

export interface ChainResult {
  chain: string;
  sector: "supermercati" | "elettronica";
  offers: number; // = loaded
  urlsTried: string[];
  error?: string;
  flyersFound: number;
  flyersFetched: number; // scaricati e attivi (usati)
  flyersExpired: number;
  rawProducts: number; // grezzi visti nelle pagine scaricate (incl. volantini scaduti)
  discarded: number; // rawProducts - offers
  reasons: DiscardReasons;
  status: "ok" | "parziale" | "fallita";
  reason: string; // italiano semplice, per l'utente
  lastOkAt: string | null;
}

export interface ChainFetchResult extends Omit<ChainResult, "chain" | "sector" | "offers"> {
  offers: Offer[];
}

/** Scarica le offerte di una catena; ritorna anche gli URL provati. */
export async function fetchChainOffers(chain: string, city: string, cfg: Partial<ScraperConfig> = {}): Promise<Offer[]> {
  const r = await fetchChainOffersDetailed(chain, city, cfg);
  if (r.error) throw new PromoQuiError(r.error);
  return r.offers;
}

const MAX_FLYERS_PER_CHAIN = 6;
const MAX_OFFERS_PER_CHAIN = 600;

export async function fetchChainOffersDetailed(chain: string, city: string, cfg: Partial<ScraperConfig> = {}): Promise<ChainFetchResult> {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const base: ChainFetchResult = {
    offers: [], urlsTried: [], flyersFound: 0, flyersFetched: 0, flyersExpired: 0,
    rawProducts: 0, discarded: 0, reasons: emptyReasons(),
    status: "fallita", reason: "", lastOkAt: null,
  };
  if (!c.enabled) return { ...base, error: "Scraper PromoQui disattivato: imposta PROMOQUI_ENABLED=true (o rimuovi PROMOQUI_ENABLED=false)", reason: "Fonte disattivata" };
  const aliases = aliasesOf(chain);
  if (!aliases.length) return { ...base, error: `Catena non mappata su PromoQui: ${chain}`, reason: "Catena non mappata sulla fonte" };
  const key = `${chain}:${city.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < c.cacheTtlMs) return { ...hit.result, urlsTried: [`cache:${key}`] };

  const citySlug = encodeURIComponent(city.toLowerCase());
  const urlsTried: string[] = [];
  const errors: string[] = [];
  const reasons = emptyReasons();
  let rawProducts = 0;
  let requests = 0;
  const get = async (url: string): Promise<string> => {
    if (requests > 0) await sleep(c.delayMs); // scraping gentile
    requests++;
    urlsTried.push(url);
    return fetchText(url, c);
  };
  // Accumula una pagina scaricata; se il volantino è scaduto/futuro le sue
  // offerte contano come scartate (volantinoScaduto/altro), mai caricate.
  const absorb = (detailed: ParseDetailed, validity: ReturnType<typeof flyerValidity>): Offer[] => {
    rawProducts += detailed.raw;
    addReasons(reasons, detailed.discarded);
    if (validity === "expired") { reasons.volantinoScaduto += detailed.offers.length; return []; }
    if (validity === "future") { reasons.altro += detailed.offers.length; return []; }
    return detailed.offers;
  };

  // 1) Landing: primo alias utile (prodotti grezzi o volantini scoperti).
  let landingFetched = false;
  let landingOffers: Offer[] = [];
  let flyerLinks: FlyerLink[] = [];
  for (const slug of aliases) {
    const url = `${c.baseUrl}/${citySlug}/${slug}`;
    try {
      const html = await get(url);
      landingFetched = true;
      const links = parseFlyerLinks(html, chain);
      const detailed = parseVolantinoDetailed(html, chain, city, url);
      if (detailed.raw === 0 && links.length === 0) {
        errors.push(`${url} -> HTTP 200 ma 0 prodotti e 0 volantini (retailer assente o pagina vuota)`);
        continue;
      }
      flyerLinks = links;
      landingOffers = absorb(detailed, flyerValidity(parseFlyerMeta(html)));
      break;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }

  // 2) Volantini: hero (primo link) prima, poi id più recenti; max 6 utili,
  //    fino a 10 tentativi se alcuni volantini sono vuoti/scaduti.
  const sorted = flyerLinks.length
    ? [flyerLinks[0], ...flyerLinks.slice(1).sort((a, b) => b.id - a.id)]
    : [];
  let flyersFetched = 0;
  let flyersExpired = 0;
  let flyerErrors = 0;
  let flyerAttempts = 0;
  const flyerOffers: Offer[] = [];
  for (const link of sorted) {
    if (flyersFetched >= MAX_FLYERS_PER_CHAIN || flyerAttempts >= 10) break;
    flyerAttempts++;
    const url = `${c.baseUrl}/volantino/${link.slug}/${link.id}`;
    try {
      const html = await get(url);
      const validity = flyerValidity(parseFlyerMeta(html));
      const detailed = parseVolantinoDetailed(html, chain, city, url);
      const usable = absorb(detailed, validity);
      if (validity === "expired") flyersExpired++;
      else if (validity !== "future" && detailed.raw > 0) { flyersFetched++; flyerOffers.push(...usable); }
    } catch (e) {
      flyerErrors++;
      errors.push((e as Error).message);
    }
  }

  // 3) Dedup landing+volantini e cap per catena.
  const seen = new Set<string>();
  const offers: Offer[] = [];
  for (const o of [...landingOffers, ...flyerOffers]) {
    const k = `${chain}|${normalizeProductKey(o.product)}|${o.price}|${o.validTo}`;
    if (seen.has(k)) { reasons.duplicato++; continue; }
    if (offers.length >= MAX_OFFERS_PER_CHAIN) { reasons.altro++; continue; }
    seen.add(k);
    offers.push({ ...o, id: `pq-${chain}-${offers.length}` });
  }

  const loaded = offers.length;
  const discarded = rawProducts - loaded;
  let status: ChainResult["status"];
  let reason: string;
  if (loaded > 0) {
    // I duplicati non sono una perdita (stesso prodotto in più volantini):
    // "molti scartati" guarda solo gli scarti veri.
    const manyDiscarded = rawProducts > 0 && (discarded - reasons.duplicato) / rawProducts >= 0.5;
    status = manyDiscarded || flyerErrors > 0 ? "parziale" : "ok";
    reason = status === "ok"
      ? "Offerte caricate dai volantini attivi"
      : flyerErrors > 0
        ? "Offerte caricate, ma alcuni volantini non sono stati letti"
        : "Offerte caricate, ma molti prodotti grezzi sono stati scartati";
  } else {
    status = "fallita";
    if (!landingFetched) reason = "Fonte non raggiungibile";
    else if (flyerLinks.length === 0 && rawProducts === 0) reason = `Nessun volantino attivo a ${city}`;
    else if (flyersExpired > 0 && reasons.volantinoScaduto > 0 && reasons.nonRiconosciuto === 0) reason = "Volantini scaduti, nessuno attivo";
    else if (reasons.nonRiconosciuto > 0) reason = "Prodotti trovati ma non riconosciuti dal catalogo";
    else if (flyerAttempts > 0) reason = "Volantino senza prodotti leggibili";
    else if (rawProducts > 0) reason = "Pagina senza prodotti leggibili";
    else reason = `Nessun volantino attivo a ${city}`;
  }

  const result: ChainFetchResult = {
    offers, urlsTried,
    ...(loaded === 0
      ? { error: [...errors, `${chain}: 0 offerte (raw=${rawProducts}, volantini trovati=${flyerLinks.length}, scaricati attivi=${flyersFetched}, scaduti=${flyersExpired})`].join(" | ") }
      : {}),
    flyersFound: flyerLinks.length, flyersFetched, flyersExpired,
    rawProducts, discarded, reasons, status, reason,
    lastOkAt: loaded > 0 ? new Date().toISOString() : null,
  };
  if (loaded > 0) cache.set(key, { at: Date.now(), result });
  return result;
}

/** Scarica tutte le catene, una alla volta, con dettaglio per catena. */
export async function fetchAllChains(chains: string[], city: string, cfg: Partial<ScraperConfig> = {}): Promise<{ offers: Offer[]; failed: string[]; perChain: ChainResult[] }> {
  const offers: Offer[] = [];
  const failed: string[] = [];
  const perChain: ChainResult[] = [];
  for (const chain of chains) {
    const r = await fetchChainOffersDetailed(chain, city, cfg);
    perChain.push({
      chain, sector: sectorOf(chain), offers: r.offers.length, urlsTried: r.urlsTried,
      error: r.error, flyersFound: r.flyersFound, flyersFetched: r.flyersFetched,
      flyersExpired: r.flyersExpired, rawProducts: r.rawProducts, discarded: r.discarded,
      reasons: r.reasons, status: r.status, reason: r.reason, lastOkAt: r.lastOkAt,
    });
    if (r.error) failed.push(`${chain}: ${r.error}`);
    offers.push(...r.offers);
  }
  return { offers, failed, perChain };
}

export function clearCache() { cache.clear(); }
