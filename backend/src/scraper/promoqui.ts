// ============================================================================
// LIVELLO 2 — PROMOQUI PUBBLICO (quello che funziona OGGI, senza chiavi).
// ----------------------------------------------------------------------------
// Perché PromoQui "ci riesce": è ShopFully e riceve i volantini direttamente
// dai retailer. Noi NON abbiamo quel feed: leggiamo le pagine pubbliche che
// PromoQui stesso espone (stesso sito che chiunque apre nel browser) e
// parsiamo i dati strutturati che quelle pagine già contengono (JSON-LD).
// È lettura di pagine pubbliche lato server, con UA onesto, timeout e
// ritardi educati — NON evasione anti-bot: niente CAPTCHA bypass, niente
// headless stealth, niente proxy rotanti. Se PromoQui blocca o cambia
// markup, il modulo ritorna un errore esplicito per catena (mai dati finti)
// e il server resta sul fallback demo dichiarato.
// Sorgenti provate, in ordine, per ogni catena:
//   1. https://www.promoqui.it/<citta>/<slug>        (pagina volantino)
//   2. https://api.promoqui.it/<citta>/<slug>         (mirror API pubblico)
//   3. https://www.promoqui.it/<citta>/<slug>/volantino (variante)
// Parser: JSON-LD (anche @graph), __NEXT_DATA__ embedded, Store/LocalBusiness
// per indirizzi dei punti vendita. Prezzi accettati anche come stringhe
// ("€ 0,99"). Coordinate: PromoQui espone indirizzi e distanze, NON lat/lng
// nelle pagine lette — le coordinate sono approssimate attorno al centro
// città con jitter deterministico per punto vendita (documentato; il livello
// 1 ShopFully dà le coordinate reali). La distanza mostrata è quindi
// "circa", non una misura GPS del negozio.
// ============================================================================
import { categorizeWithFallback } from "../categorize.js";
import { parseQuantityDetailed } from "../quantityParser.js";
import { displayTitle, cleanBrand, cleanAddress } from "../textClean.js";
import type { Offer, Store } from "../../../shared/types.js";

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

// Catene mappate su slug PromoQui (verificare sul sito: gli slug cambiano).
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
};

// Centro città di fallback per le coordinate approssimate (Roma di default).
export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  roma: { lat: 41.9028, lng: 12.4964 },
};

const cache = new Map<string, { at: number; offers: Offer[] }>();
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
  const dLng = ((((h >> 3) % 100) / 100) - 0.5) * 0.08; // ±~3 km: i negozi restano nel raggio di 10 km dal centro città
  return { lat: Math.round((lat + dLat) * 10000) / 10000, lng: Math.round((lng + dLng) * 10000) / 10000 };
}

function offerFromItem(item: Record<string, unknown>, chain: string, city: string, sourceUrl: string, idx: number, stores: Store[]): Offer | null {
  const graphName = (item.itemOffered ?? {}) as Record<string, unknown>;
  const name: string | undefined = (item.name as string) ?? (graphName.name as string);
  const offersRaw = item.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
  const offerObj = Array.isArray(offersRaw) ? offersRaw[0] : offersRaw;
  const price = parsePrice(offerObj?.price ?? item.price);
  if (!name || price === null) return null;
  const cat = categorizeWithFallback(name);
  if (!cat) return null;
  const brand = cleanBrand(String(((item.brand as Record<string, unknown>)?.name as string) ?? (item.brand as string) ?? ""));
  const raw = rawStrings(item).join(" \u00b7 ");
  const qty = parseQuantityDetailed([String(offerObj?.description ?? item.description ?? ""), name, raw], price, name);
  const format = qty.formatLabel;
  const oldPrice = parsePrice(offerObj?.listPrice ?? (offerObj as Record<string, unknown> | undefined)?.highPrice);
  const store = stores.length ? stores[idx % stores.length] : {
    id: `${chain}-${city}`, chain, name: chain, address: "", city, cap: "", lat: 0, lng: 0,
  };
  return {
    id: `pq-${chain}-${idx}`,
    atomic: cat.atomic, macro: cat.macro, product: name,
    displayTitle: displayTitle(name, brand), brand,
    format, quantityValue: qty.value, quantityUnit: qty.unit, price, unitConfidence: qty.confidence,
    ...(oldPrice && oldPrice > price ? { oldPrice, discountPct: Math.round((1 - price / oldPrice) * 100) } : {}),
    pricePerUnit: qty.pricePerUnit, pricePerUnitLabel: qty.pricePerUnitLabel,
    store,
    validFrom: String(offerObj?.validFrom ?? item.validFrom ?? ""),
    validTo: String(offerObj?.priceValidUntil ?? offerObj?.validThrough ?? item.validTo ?? ""),
    source: "promoqui", sourceUrl,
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
 * Sono i prodotti in evidenza del volantino (retailerHeroFlyerGibs,
 * flyerGibsData.flyerGibs, topOffers). `categorize()` scarta i non alimentari.
 */
function walkGibs(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) { for (const v of node) walkGibs(v, out); return; }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const settings = o.settings as Record<string, unknown> | undefined;
    if (typeof o.title === "string" && settings && typeof settings.price === "string") out.push(o);
    for (const v of Object.values(o)) walkGibs(v, out);
  }
}

function offerFromGib(gib: Record<string, unknown>, chain: string, city: string, sourceUrl: string, idx: number, stores: Store[], validFrom: string, validTo: string): Offer | null {
  const name = String(gib.title ?? "");
  const settings = (gib.settings ?? {}) as Record<string, unknown>;
  const price = parsePrice(settings.price);
  if (!name || price === null) return null;
  const cat = categorizeWithFallback(`${name} ${String(settings.shared_category ?? "")}`);
  if (!cat) return null; // non alimentare / non in catalogo: scartato, non inventato
  const brandRaw = settings.brand as Record<string, unknown> | string | undefined;
  const brand = cleanBrand(typeof brandRaw === "string" ? brandRaw : String((brandRaw?.name as string) ?? (gib.brand as string) ?? ""));
  const raw = rawStrings(gib).join(" \u00b7 ");
  const qty = parseQuantityDetailed([name, raw], price, name);
  const format = qty.formatLabel;
  const starting = (settings.starting_price ?? {}) as Record<string, unknown>;
  const oldPrice = parsePrice(starting.digits);
  const store = stores.length ? stores[idx % stores.length] : {
    id: `${chain}-${city}`, chain, name: chain, address: "", city, cap: "", lat: 0, lng: 0,
  };
  return {
    id: `pq-${chain}-${idx}`,
    atomic: cat.atomic, macro: cat.macro, product: name,
    displayTitle: displayTitle(name, brand), brand,
    format, quantityValue: qty.value, quantityUnit: qty.unit, price, unitConfidence: qty.confidence,
    ...(oldPrice && oldPrice > price ? { oldPrice, discountPct: Math.round((1 - price / oldPrice) * 100) } : {}),
    pricePerUnit: qty.pricePerUnit, pricePerUnitLabel: qty.pricePerUnitLabel,
    store, validFrom, validTo, source: "promoqui", sourceUrl,
  };
}

/** Estrae offerte da JSON-LD (anche @graph), __NEXT_DATA__ e JSON embedded. */
export function parseVolantino(html: string, chain: string, city: string, sourceUrl: string): Offer[] {
  const center = CITY_CENTERS[city.toLowerCase()] ?? { lat: 41.9028, lng: 12.4964 };
  const addresses = parseStoreAddresses(html, city);
  const stores: Store[] = addresses.map((address, i) => {
    const c = jitter(center.lat, center.lng, `${chain}-${address}`);
    return { id: `${chain}-${city}-${i}`, chain, name: chain, address: cleanAddress(chain, address, city), city, cap: "", lat: c.lat, lng: c.lng };
  });
  if (stores.length === 0) {
    // La pagina non elenca indirizzi (es. Eurospin, Penny): un punto vendita
    // di default vicino al centro città, MAI lat/lng 0 (che verrebbe filtrato
    // fuori dal raggio). Distanza approssimata, dichiarata nel README.
    const c = jitter(center.lat, center.lng, `${chain}-default`);
    stores.push({ id: `${chain}-${city}-0`, chain, name: chain, address: "", city, cap: "", lat: c.lat, lng: c.lng });
  }
  const offers: Offer[] = [];
  const seen = new Set<string>();
  const push = (item: Record<string, unknown>) => {
    const o = offerFromItem(item, chain, city, sourceUrl, offers.length, stores);
    if (!o) return;
    const key = `${o.product}|${o.price}`;
    if (seen.has(key)) return;
    seen.add(key); offers.push(o);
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
      for (const it of items) push(it as Record<string, unknown>);
    } catch { /* blocco non valido: si salta */ }
  }
  // 2) __NEXT_DATA__ (pagine Next.js: prodotti "gib" del volantino embedded)
  const nextMatch = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch) {
    try {
      const data = JSON.parse(nextMatch[1]);
      // Validità del volantino hero (es. start_date 2026-12-01 / end_date 2026-12-31).
      const validFrom = nextMatch[1].match(/"start_date"\s*:\s*"([^"]+)"/)?.[1]?.slice(0, 10) ?? "";
      const validTo = nextMatch[1].match(/"end_date"\s*:\s*"([^"]+)"/)?.[1]?.slice(0, 10) ?? "";
      const gibs: Record<string, unknown>[] = [];
      walkGibs(data, gibs);
      for (const gib of gibs) {
        const o = offerFromGib(gib, chain, city, sourceUrl, offers.length, stores, validFrom, validTo);
        if (!o) continue;
        const key = `${o.product}|${o.price}`;
        if (seen.has(key)) continue;
        seen.add(key); offers.push(o);
      }
      // Fallback generico nome+prezzo (altre forme di JSON embedded).
      const found: Record<string, unknown>[] = [];
      walkJson(data, found); found.forEach(push);
    } catch { /* ignora */ }
  }
  // 3) Altri JSON embedded con "price" (fallback generico, solo oggetti con nome)
  if (offers.length === 0) {
    for (const m of html.matchAll(/\{[^{}]*"price"\s*:\s*["']?[\d.,]+[^{}]*\}/g)) {
      try { push(JSON.parse(m[0])); } catch { /* ignora */ }
    }
  }
  return offers.slice(0, 100); // max 100 per catena per refresh
}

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

export interface ChainResult { chain: string; offers: number; urlsTried: string[]; error?: string }

/** Scarica le offerte di una catena provando più URL; ritorna anche gli URL provati. */
export async function fetchChainOffers(chain: string, city: string, cfg: Partial<ScraperConfig> = {}): Promise<Offer[]> {
  const r = await fetchChainOffersDetailed(chain, city, cfg);
  if (r.error) throw new PromoQuiError(r.error);
  return r.offers;
}

export async function fetchChainOffersDetailed(chain: string, city: string, cfg: Partial<ScraperConfig> = {}): Promise<{ offers: Offer[]; urlsTried: string[]; error?: string }> {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  if (!c.enabled) return { offers: [], urlsTried: [], error: "Scraper PromoQui disattivato: imposta PROMOQUI_ENABLED=true (o rimuovi PROMOQUI_ENABLED=false)" };
  const slug = CHAIN_SLUGS[chain];
  if (!slug) return { offers: [], urlsTried: [], error: `Catena non mappata su PromoQui: ${chain}` };
  const key = `${chain}:${city.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < c.cacheTtlMs) return { offers: hit.offers, urlsTried: [`cache:${key}`] };

  const citySlug = encodeURIComponent(city.toLowerCase());
  const urls = [
    `${c.baseUrl}/${citySlug}/${slug}`,
    `https://api.promoqui.it/${citySlug}/${slug}`,
    `${c.baseUrl}/${citySlug}/${slug}/volantino`,
  ];
  const errors: string[] = [];
  for (const url of urls) {
    try {
      const html = await fetchText(url, c);
      const offers = parseVolantino(html, chain, city, url);
      await sleep(c.delayMs);
      if (offers.length > 0) {
        cache.set(key, { at: Date.now(), offers });
        return { offers, urlsTried: urls.slice(0, urls.indexOf(url) + 1) };
      }
      errors.push(`${url} -> HTTP 200 ma 0 offerte strutturate (JSON-LD/__NEXT_DATA__ assenti o senza prezzi)`);
    } catch (e) {
      errors.push((e as Error).message);
    }
    await sleep(c.delayMs);
  }
  return { offers: [], urlsTried: urls, error: errors.join(" | ") };
}

/** Scarica tutte le catene, una alla volta, con dettaglio per catena. */
export async function fetchAllChains(chains: string[], city: string, cfg: Partial<ScraperConfig> = {}): Promise<{ offers: Offer[]; failed: string[]; perChain: ChainResult[] }> {
  const offers: Offer[] = [];
  const failed: string[] = [];
  const perChain: ChainResult[] = [];
  for (const chain of chains) {
    const r = await fetchChainOffersDetailed(chain, city, cfg);
    perChain.push({ chain, offers: r.offers.length, urlsTried: r.urlsTried, error: r.error });
    if (r.error) failed.push(`${chain}: ${r.error}`);
    offers.push(...r.offers);
  }
  return { offers, failed, perChain };
}

export function clearCache() { cache.clear(); }
