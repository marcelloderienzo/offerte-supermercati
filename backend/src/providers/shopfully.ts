// ============================================================================
// LIVELLO 1 — SHOPFULLY DELIVERY API (UFFICIALE, LA VIA OTTIMALE E STABILE)
// ----------------------------------------------------------------------------
// Perché PromoQui "ci riesce" e noi no: PromoQui È ShopFully SpA. I retailer
// le mandano direttamente volantini e feed (accordi commerciali, pubblicità
// a pagamento). Non fa scraping alla cieca: riceve i dati alla fonte.
// La stessa ShopFully espone quei dati ai publisher autorizzati con la
// Delivery API — è quella la via ottimale, non un trucco per aggirare blocchi.
//
// Fonti verificate (ricerca web 10 dic 2026):
// - GitBook "API Integration — Getting Started for Publishers":
//   https://shopfully.gitbook.io/api-integration-getting-started-for-publishers/
//   (la pagina diretta risponde 401: il materiale è riservato ai destinatari
//   autorizzati — serve chiedere l'accesso, vedi README §5.1)
// - Content API stage:      https://delivery.ws-stage.offerista.com/offers
// - Content API produzione: https://delivery.offerista.com/offers
// - Doc endpoint produzione: https://delivery.offerista.com/documentation/index.html
// - Esempi documentati:
//     /offers?with_store=true&with_company=true&geo=<lat>,<long>
//     /offers?geo=<lat>,<long>&layout_version=4&limit=0,20&sort=popularity,desc&type=brochure
//     /stores?first_by_company=true&geo=<lat>,<long>&has_offers=true&limit=,10&sort=distance,asc
//     /offers/brochures/<id>?geo=<lat>,<long>&with_company=true&with_store=true
// - Paginazione: di default 10 risultati; limit max 1000 ("limit=0,1000").
// - Rate limit dichiarato: 600 richieste / 5 minuti per IP.
// - La doc SCONSIGLIA la cache: offerte dipendono dalla posizione e si
//   aggiornano ogni ora — il refresh va fatto a ogni richiesta/aggiornamento.
//
// VERITÀ IMPORTANTE: la Delivery API restituisce VOLANTINI (brochure) e
// NEGOZI con coordinate/orari reali — NON righe prodotto "Latte €0,99".
// Per il prezzo per prodotto serve comunque il livello 2 (pagine prodotto
// PromoQui, es. api.promoqui.it/offerte/pasta) oppure il parsing delle
// pagine del volantino. Il livello 1 dà però l'elenco autorevole e stabile
// di volantini attivi + negozi reali con geo, che è esattamente ciò che
// rende fragile lo scraping da solo.
//
// AUTENTICAZIONE: le credenziali arrivano dal referente Shopfully (ruoli
// "offers" per la Content API, "tracking" per la Tracking API). Senza
// chiave questo livello si SALTA con un log esplicito — mai con dati finti.
// Variabili d'ambiente:
//   SHOPFULLY_API_KEY  — chiave/credenziale autorizzata (mai nel codice)
//   SHOPFULLY_API_BASE — default produzione https://delivery.offerista.com
//   SHOPFULLY_ENV      — "prod" (default) | "stage"
// ============================================================================
import { categorizeWithFallback } from "../categorize.js";
import { parseQuantityDetailed } from "../quantityParser.js";
import { displayTitle, cleanBrand, cleanAddress } from "../textClean.js";
import type { Offer, Store } from "../../../shared/types.js";

export interface ShopfullyConfig {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export interface ShopfullyResult {
  enabled: boolean; // false = chiave mancante (livello saltato, non errore)
  skippedReason?: string;
  offers: Offer[];
  brochures: ShopfullyBrochure[];
  stores: Store[];
  failed: string[];
}

export interface ShopfullyBrochure {
  id: string;
  title: string;
  company: string;
  validFrom: string;
  validTo: string;
  storeId?: string;
  url?: string;
}

const PROD_BASE = "https://delivery.offerista.com";
const STAGE_BASE = "https://delivery.ws-stage.offerista.com";

export function shopfullyConfig(): { enabled: boolean; baseUrl: string; apiKey?: string; reason?: string } {
  const apiKey = process.env.SHOPFULLY_API_KEY?.trim();
  if (!apiKey) {
    return { enabled: false, baseUrl: PROD_BASE, reason: "SHOPFULLY_API_KEY non impostata — livello 1 saltato (serve accesso publisher autorizzato, vedi README §5.1)" };
  }
  const env = (process.env.SHOPFULLY_ENV ?? "prod").toLowerCase();
  return { enabled: true, baseUrl: process.env.SHOPFULLY_API_BASE?.trim() || (env === "stage" ? STAGE_BASE : PROD_BASE), apiKey };
}

function headers(apiKey: string): Record<string, string> {
  return { Accept: "application/json", Authorization: `Bearer ${apiKey}` };
}

async function getJson(url: string, apiKey: string, timeoutMs = 10000): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: headers(apiKey) });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`ShopFully ${res.status}: credenziali non autorizzate per questo ambiente (verifica chiave e ruolo "offers")`);
    }
    if (!res.ok) throw new Error(`ShopFully ${res.status} per ${url}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

/** Normalizza un elemento "offers" ShopFully in Offer condivisa (quando ha prezzo). */
export function mapShopfullyOffer(item: Record<string, unknown>, chain: string, city: string, sourceUrl: string): Offer | null {
  const name = String((item.title as string) ?? (item.name as string) ?? "");
  const priceRaw = (item as { price?: unknown }).price;
  const price = typeof priceRaw === "number" ? priceRaw : Number(String(priceRaw ?? "").replace(/[^\d.,]/g, "").replace(",", "."));
  if (!name || !Number.isFinite(price)) return null;
  const cat = categorizeWithFallback(name);
  if (!cat) return null;
  const qty = parseQuantityDetailed([String((item as { format?: unknown }).format ?? ""), name, JSON.stringify(item).slice(0, 2000)], price, name);
  const format = qty.formatLabel;
  const storeRaw = (item.store ?? item.company ?? {}) as Record<string, unknown>;
  const geo = (storeRaw.geo ?? {}) as Record<string, unknown>;
  return {
    id: `sf-${chain}-${String((item.id as string) ?? name)}`,
    atomic: cat.atomic, macro: cat.macro, product: name,
    displayTitle: displayTitle(name, cleanBrand(String((item as { brand?: unknown }).brand ?? ""))),
    brand: cleanBrand(String((item as { brand?: unknown }).brand ?? "")),
    format, quantityValue: qty.value, quantityUnit: qty.unit, price, unitConfidence: qty.confidence,
    pricePerUnit: qty.pricePerUnit, pricePerUnitLabel: qty.pricePerUnitLabel,
    store: {
      id: String((storeRaw.id as string) ?? `${chain}-${city}`), chain,
      name: chain,
      address: cleanAddress(chain, String((storeRaw.address as string) ?? ""), city), city, cap: "",
      lat: Number(geo.lat ?? geo.latitude ?? 0), lng: Number(geo.lng ?? geo.lon ?? geo.longitude ?? 0),
    },
    validFrom: String((item.valid_from as string) ?? (item.validFrom as string) ?? ""),
    validTo: String((item.valid_until as string) ?? (item.valid_to as string) ?? (item.validTo as string) ?? ""),
    source: "promoqui", sourceUrl,
  };
}

/**
 * Livello 1: volantini + negozi vicini via Delivery API.
 * Restituisce brochures/stores reali e, quando l'API espone prezzi per
 * prodotto, anche Offer mappate. Se la chiave manca: enabled=false.
 */
export async function fetchShopfully(opts: {
  lat?: number; lng?: number; city?: string; chains?: string[]; cfg?: ShopfullyConfig;
}): Promise<ShopfullyResult> {
  const conf = shopfullyConfig();
  const lat = opts.lat ?? 41.9028, lng = opts.lng ?? 12.4964;
  const city = opts.city ?? "Roma";
  if (!conf.enabled) {
    return { enabled: false, skippedReason: conf.reason, offers: [], brochures: [], stores: [], failed: [] };
  }
  const failed: string[] = [];
  const brochures: ShopfullyBrochure[] = [];
  const stores: Store[] = [];
  const offers: Offer[] = [];
  try {
    // 1) Negozi con offerte nel raggio (geo, ordinati per distanza).
    const storesUrl = `${conf.baseUrl}/stores?first_by_company=true&geo=${lat},${lng}&has_offers=true&limit=0,100&sort=distance,asc`;
    const storesJson = await getJson(storesUrl, conf.apiKey!, opts.cfg?.timeoutMs) as { stores?: unknown[]; data?: unknown[] };
    const storeItems = (storesJson.stores ?? storesJson.data ?? []) as Record<string, unknown>[];
    for (const s of storeItems) {
      const geo = (s.geo ?? {}) as Record<string, unknown>;
      stores.push({
        id: String(s.id ?? `${s.company_name ?? "store"}-${city}`),
        chain: String((s.company_name as string) ?? (s.company as string) ?? ""),
        name: String((s.name as string) ?? ""),
        address: String((s.address as string) ?? ""), city, cap: String((s.zip as string) ?? (s.postal_code as string) ?? ""),
        lat: Number(geo.lat ?? geo.latitude ?? 0), lng: Number(geo.lng ?? geo.lon ?? geo.longitude ?? 0),
      });
    }
    // 2) Volantini (brochure) attivi vicino alla posizione.
    const offersUrl = `${conf.baseUrl}/offers?with_store=true&with_company=true&geo=${lat},${lng}&type=brochure&limit=0,100&sort=popularity,desc`;
    const offersJson = await getJson(offersUrl, conf.apiKey!, opts.cfg?.timeoutMs) as { offers?: unknown[]; data?: unknown[] };
    const items = (offersJson.offers ?? offersJson.data ?? []) as Record<string, unknown>[];
    for (const it of items) {
      const company = String((it.company_name as string) ?? ((it.company as Record<string, unknown>)?.name as string) ?? "");
      brochures.push({
        id: String(it.id ?? ""), title: String((it.title as string) ?? (it.name as string) ?? ""),
        company, validFrom: String((it.valid_from as string) ?? ""), validTo: String((it.valid_until as string) ?? (it.valid_to as string) ?? ""),
        storeId: String(((it.store as Record<string, unknown>)?.id as string) ?? ""),
        url: String((it.url as string) ?? ""),
      });
      const mapped = mapShopfullyOffer(it, company || "ShopFully", city, offersUrl);
      if (mapped) offers.push(mapped);
    }
  } catch (e) {
    failed.push(`shopfully: ${(e as Error).message}`);
  }
  return { enabled: true, offers, brochures, stores, failed };
}
