// Client dati — l'app NON chiama mai PromoQui direttamente.
// Ogni mattina GitHub Actions aggiorna docs/offers.json; l'app lo scarica
// in background da GitHub Pages. URL di produzione PREDEFINITO: l'utente
// non deve configurare nulla. L'override username (Impostazioni > Avanzate)
// è solo per chi vuole puntare a un altro repo; se fallisce, si ricade
// sull'URL di produzione. Nessun token nell'app.
// REGOLA: un refresh vuoto/invalido NON cancella mai i dati buoni.
import MiniSearch from "minisearch";
import { get as idbGet, set as idbSet } from "idb-keyval";
import { normalizeOffer, humanDate } from "./format";

const BASE = import.meta.env.VITE_API_URL ?? "";
export const HAS_BACKEND = BASE.length > 0;
const OFFERS_URL = import.meta.env.VITE_OFFERS_URL ?? "";
export const PRODUCTION_OFFERS_URL =
  "https://marcelloderienzo.github.io/offerte-supermercati/offers.json";
export const GITHUB_USERNAME_KEY = "githubUsername";
export const OFFERS_URL_OVERRIDE_KEY = "offers-url-override"; // solo test locale

export function isValidGithubUsername(u: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(u.trim());
}
export function getGithubUsername(): string {
  try { return (localStorage.getItem(GITHUB_USERNAME_KEY) ?? "").trim(); } catch { return ""; }
}
export function setGithubUsername(u: string): void {
  try { localStorage.setItem(GITHUB_USERNAME_KEY, u.trim()); } catch { /* storage negato */ }
}
export function githubOffersUrl(username = getGithubUsername()): string {
  const u = username.trim();
  try {
    const override = (localStorage.getItem(OFFERS_URL_OVERRIDE_KEY) ?? "").trim();
    if (override) return override;
  } catch { /* nessun override */ }
  if (!isValidGithubUsername(u)) return PRODUCTION_OFFERS_URL;
  return `https://${u.toLowerCase()}.github.io/offerte-supermercati/offers.json`;
}

/** Negozio reale (OpenStreetMap) o punto stimato dell'offerta. */
export interface ApiStore {
  id: string; chain: string; name: string; address: string; city: string; cap: string;
  lat: number; lng: number;
  /** true = punto stimato (centro città/catena); false/assente = negozio reale. */
  estimated?: boolean;
  source?: string;
}
export interface ApiOffer {
  id: string; atomic: string; macro: string; product: string; displayTitle?: string; brand: string;
  format: string; quantityValue?: number; quantityUnit?: string;
  price: number; oldPrice?: number; pricePerUnit: number;
  pricePerUnitLabel: string; discountPct?: number;
  unitConfidence?: "verified" | "ambiguous" | "piece";
  store: ApiStore & { distanceKm?: number };
  validFrom: string; validTo: string; source: string; sourceUrl?: string;
}
export interface OffersResponse {
  offers: ApiOffer[]; total: number; source: string; demo: boolean; refreshedAt: string; chains: string[];
  stores?: ApiStore[]; flyers?: number; coverage?: Coverage | null;
}

/** Statistica di copertura: trovate nelle fonti lette vs caricate in app. */
export interface CoverageChain {
  chain: string;
  sector: "supermercati" | "elettronica";
  status: "ok" | "parziale" | "fallita";
  discovered: number; loaded: number; discarded: number;
  reasons: Record<string, number>;
  reason: string;
  flyersFound: number; flyersFetched: number;
  stores: number;
  lastOkAt?: string; previousLoaded?: number; delta?: number;
}
export interface Coverage {
  generatedAt: string; city: string;
  totals: {
    discovered: number; loaded: number; discarded: number; duplicates?: number; uniqueDiscovered?: number; coveragePct: number;
    chainsOk: number; chainsPartial: number; chainsFailed: number; flyers: number;
  };
  previous: { loaded: number; delta: number; previousAt: string } | null;
  byChain: CoverageChain[];
}
export interface Suggest { atomic: string; macro: string; count: number }
export interface RefreshResult {
  ok: boolean; source: string; mode: string; fetched: number;
  failed: string[]; perChain: { chain: string; offers: number; error?: string }[];
  providersTried: { name: string; status: string; detail: string }[];
  refreshedAt: string; note: string;
  stores?: ApiStore[]; flyers?: number; coverage?: Coverage | null;
}
export interface DatasetInfo {
  refreshedAt: string; source: string;
  origin: "backend" | "github" | "hosted-json" | "cache" | "embedded";
  city: string; failedChains: string[]; offers: ApiOffer[];
  /** Negozi reali OSM per catena; [] con dati vecchi senza stores. */
  stores: ApiStore[];
  /** Numero di volantini sorgente, se il dataset lo dichiara. */
  flyers?: number;
  /** Statistica di copertura; null/assente con file vecchi. */
  coverage?: Coverage | null;
}

const CACHE_KEY = "offers-cache-v2";
const LAST_CHECK_KEY = "offers-last-meta-check";
const chainName = (f: string) => String(f).split(":")[0].trim();
const stripAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Validazione schema prima di sostituire i dati buoni. */
export function validateOffers(raw: unknown): ApiOffer[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const good = (raw as ApiOffer[]).filter(
    (o) => o && typeof o.product === "string" && o.product.trim() &&
      typeof o.price === "number" && o.price > 0 && o.store?.chain && o.macro,
  );
  if (good.length < raw.length * 0.8) return null;
  return good.map(normalizeOffer);
}

/** Negozi reali validati; input assente/invalido => [] (dati vecchi ok). */
export function validateStores(raw: unknown): ApiStore[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ApiStore[] = [];
  for (const s of raw as ApiStore[]) {
    if (!s || typeof s.chain !== "string" || !s.chain.trim()) continue;
    const lat = Number(s.lat), lng = Number(s.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) continue;
    const id = typeof s.id === "string" && s.id ? s.id : `${s.chain}-${lat}-${lng}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id, chain: s.chain.trim(),
      name: typeof s.name === "string" && s.name.trim() ? s.name : s.chain.trim(),
      address: typeof s.address === "string" ? s.address : "",
      city: typeof s.city === "string" ? s.city : "",
      cap: typeof s.cap === "string" ? s.cap : "",
      lat, lng,
      ...(typeof s.estimated === "boolean" ? { estimated: s.estimated } : {}),
      ...(typeof s.source === "string" ? { source: s.source } : {}),
    });
  }
  return out;
}

/** Conteggio volantini valido, altrimenti undefined. */
export function validateFlyers(raw: unknown): number | undefined {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const count = (v: unknown): number => Math.max(0, Math.round(num(v)));

/** Coverage validata/normalizzata; assente o malformata => null (fallback UI). */
export function validateCoverage(raw: unknown): Coverage | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Coverage;
  if (!c.totals || typeof c.totals !== "object" || !Array.isArray(c.byChain)) return null;
  const byChain: CoverageChain[] = [];
  for (const r of c.byChain) {
    if (!r || typeof r.chain !== "string" || !r.chain.trim()) continue;
    const reasons: Record<string, number> = {};
    if (r.reasons && typeof r.reasons === "object") {
      for (const [k, v] of Object.entries(r.reasons)) {
        const n = count(v);
        if (n > 0) reasons[k] = n;
      }
    }
    byChain.push({
      chain: r.chain.trim(),
      sector: r.sector === "elettronica" ? "elettronica" : "supermercati",
      status: r.status === "ok" || r.status === "parziale" ? r.status : "fallita",
      discovered: count(r.discovered), loaded: count(r.loaded), discarded: count(r.discarded),
      reasons,
      reason: typeof r.reason === "string" ? r.reason : "",
      flyersFound: count(r.flyersFound), flyersFetched: count(r.flyersFetched),
      stores: count(r.stores),
      ...(typeof r.lastOkAt === "string" && r.lastOkAt ? { lastOkAt: r.lastOkAt } : {}),
      ...(r.previousLoaded !== undefined ? { previousLoaded: count(r.previousLoaded) } : {}),
      ...(r.delta !== undefined && Number.isFinite(Number(r.delta)) ? { delta: Math.round(Number(r.delta)) } : {}),
    });
  }
  const t = c.totals;
  const discovered = count(t.discovered), loaded = count(t.loaded);
  return {
    generatedAt: typeof c.generatedAt === "string" ? c.generatedAt : "",
    city: typeof c.city === "string" && c.city ? c.city : "Roma",
    totals: {
      discovered, loaded, discarded: count(t.discarded),
      duplicates: count((t as { duplicates?: unknown }).duplicates),
      uniqueDiscovered: count((t as { uniqueDiscovered?: unknown }).uniqueDiscovered) || discovered,
      coveragePct: Number.isFinite(Number(t.coveragePct))
        ? Math.min(100, Math.max(0, num(t.coveragePct)))
        : discovered > 0 ? Math.round((loaded / discovered) * 1000) / 10 : 0,
      chainsOk: count(t.chainsOk), chainsPartial: count(t.chainsPartial),
      chainsFailed: count(t.chainsFailed), flyers: count(t.flyers),
    },
    previous: c.previous && typeof c.previous === "object"
      ? {
          loaded: count(c.previous.loaded),
          delta: Math.round(num(c.previous.delta, loaded - count(c.previous.loaded))),
          previousAt: typeof c.previous.previousAt === "string" ? c.previous.previousAt : "",
        }
      : null,
    byChain,
  };
}

async function saveCache(d: DatasetInfo) {
  const payload = {
    refreshedAt: d.refreshedAt, source: d.source, city: d.city,
    failedChains: d.failedChains, offers: d.offers,
    stores: d.stores ?? [], flyers: d.flyers, coverage: d.coverage ?? null,
  };
  try { await idbSet(CACHE_KEY, payload); }
  catch {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(payload)); } catch { /* pieno: resta embedded */ }
  }
}

async function loadCache(): Promise<DatasetInfo | null> {
  try {
    const fromIdb = await idbGet(CACHE_KEY) as Omit<DatasetInfo, "origin"> | undefined;
    if (fromIdb?.offers?.length && fromIdb.refreshedAt) {
      const offers = validateOffers(fromIdb.offers);
      // Cache vecchia senza stores/flyers: migrazione con fallback vuoti.
      if (offers) return {
        ...fromIdb, offers, origin: "cache",
        failedChains: fromIdb.failedChains ?? [],
        stores: validateStores(fromIdb.stores), flyers: validateFlyers(fromIdb.flyers),
        coverage: validateCoverage(fromIdb.coverage),
      };
    }
  } catch { /* IndexedDB non disponibile: fallback sotto */ }
  try {
    for (const key of [CACHE_KEY, "offers-cache-v1"]) {
      const v = localStorage.getItem(key);
      if (!v) continue;
      const d = JSON.parse(v) as Omit<DatasetInfo, "origin">;
      const offers = validateOffers(d.offers);
      if (offers && d.refreshedAt) {
        const ds: DatasetInfo = {
          ...d, offers, origin: "cache",
          failedChains: d.failedChains ?? [],
          stores: validateStores(d.stores), flyers: validateFlyers(d.flyers),
          coverage: validateCoverage(d.coverage),
        };
        void saveCache(ds); // migra a IndexedDB
        return ds;
      }
    }
  } catch { /* cache corrotta: si usa embedded */ }
  return null;
}

async function embeddedDataset(): Promise<DatasetInfo> {
  const { EMBEDDED } = await import("./embedded");
  return {
    refreshedAt: EMBEDDED.refreshedAt, source: EMBEDDED.source, city: EMBEDDED.city,
    failedChains: (EMBEDDED.failedChains ?? []).map(chainName),
    offers: validateOffers(EMBEDDED.offers) ?? EMBEDDED.offers, origin: "embedded",
    stores: validateStores(EMBEDDED.stores), flyers: validateFlyers(EMBEDDED.flyers),
    coverage: validateCoverage(EMBEDDED.coverage),
  };
}

let current: DatasetInfo | null = null;
let currentPromise: Promise<DatasetInfo> | null = null;
export async function getDataset(): Promise<DatasetInfo> {
  if (current) return current;
  if (!currentPromise) {
    currentPromise = (async () => (await loadCache()) ?? embeddedDataset())();
  }
  current = await currentPromise;
  return current;
}

// --- Ricerca fuzzy (MiniSearch) + sinonimi italiani ---
const SYNONYMS: Record<string, string[]> = {
  evo: ["olio", "extravergine"],
  scottex: ["carta", "cucina"],
  pomodoro: ["passata", "pelati", "pomodori"],
  caffe: ["caffè"],
  the: ["tè"],
  wurstel: ["wurstel"],
  detersivo: ["ammorbidente", "lavatrice"],
  bibita: ["cola", "fanta", "aranciata"],
  carne: ["pollo", "manzo", "maiale", "prosciutto"],
  pesce: ["salmone", "orata", "branzino", "tonno"],
};
let searchIndex: MiniSearch<ApiOffer> | null = null;
let searchIndexKey = "";
function getIndex(offers: ApiOffer[]): MiniSearch<ApiOffer> {
  const key = `${offers.length}:${offers[0]?.id ?? ""}:${offers[offers.length - 1]?.id ?? ""}`;
  if (searchIndex && searchIndexKey === key) return searchIndex;
  const ms = new MiniSearch<ApiOffer>({
    fields: ["atomic", "displayTitle", "product", "brand", "macro"],
    storeFields: ["id"],
    searchOptions: {
      boost: { atomic: 4, displayTitle: 3, product: 3, brand: 2, macro: 1 },
      fuzzy: 0.2, prefix: true, combineWith: "OR",
    },
    processTerm: (term) => stripAccents(term),
  });
  ms.addAll(offers);
  searchIndex = ms; searchIndexKey = key;
  return ms;
}
function fuzzyIds(offers: ApiOffer[], q: string): Set<string> | null {
  const needle = stripAccents(q.trim());
  if (!needle) return null;
  const expanded = [needle, ...(SYNONYMS[needle] ?? []).map(stripAccents)].join(" ");
  try {
    const results = getIndex(offers).search(expanded);
    return new Set(results.map((r) => String(r.id)));
  } catch { return null; }
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${BASE}${path}`);
  if (!r.ok) throw new Error(`API ${r.status}`);
  return r.json() as Promise<T>;
}

async function localOffers(params: Record<string, string | number>): Promise<OffersResponse> {
  const { withDistance, sortOffers } = await import("./embedded");
  const ds = await getDataset();
  const lat = Number(params.lat ?? 41.9028);
  const lng = Number(params.lng ?? 12.4964);
  const radiusKm = Number(params.radius_km ?? 10);
  const q = String(params.q ?? "").trim();
  const macro = String(params.macro ?? "");
  const atomic = String(params.atomic ?? "");
  const chain = String(params.chain ?? "");
  const sort = (params.sort as "best" | "nearest" | "expiring" | "discount") ?? "best";
  let list = withDistance(ds.offers, lat, lng, ds.stores ?? []).filter((o) => (o.store.distanceKm ?? 999) <= radiusKm);
  if (q) {
    // Query = categoria esatta ("pasta", "formaggio"): solo quella categoria,
    // niente inquinamento fuzzy ("pasta filata" non è pasta).
    const exactAtomic = list.filter((o) => stripAccents(o.atomic) === stripAccents(q));
    const ids = exactAtomic.length ? new Set(exactAtomic.map((o) => o.id)) : fuzzyIds(list, q);
    if (ids) list = list.filter((o) => ids.has(o.id));
    else list = list.filter((o) => stripAccents(`${o.atomic} ${o.product} ${o.brand} ${o.macro}`).includes(stripAccents(q)));
  }
  if (macro) list = list.filter((o) => o.macro === macro);
  if (atomic) list = list.filter((o) => o.atomic.toLowerCase() === atomic.toLowerCase());
  if (chain) list = list.filter((o) => o.store.chain.toLowerCase() === chain.toLowerCase());
  const sorted = sortOffers(list, sort);
  return {
    offers: sorted, total: sorted.length, source: ds.source,
    demo: ds.source === "demo", refreshedAt: ds.refreshedAt,
    chains: [...new Set(sorted.map((o) => o.store.chain))].sort(),
  };
}

async function localSuggest(q: string): Promise<{ suggestions: Suggest[] }> {
  const ds = await getDataset();
  const ids = fuzzyIds(ds.offers, q);
  const counts = new Map<string, { macro: string; count: number }>();
  for (const o of ds.offers) {
    if (ids ? !ids.has(o.id) : !stripAccents(o.atomic).includes(stripAccents(q))) continue;
    const cur = counts.get(o.atomic) ?? { macro: o.macro, count: 0 };
    cur.count += 1;
    counts.set(o.atomic, cur);
  }
  return {
    suggestions: [...counts.entries()]
      .map(([atomic, v]) => ({ atomic, macro: v.macro, count: v.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  };
}

const failNote = (ds: DatasetInfo) =>
  `Impossibile aggiornare ora. Mostro le ${ds.offers.length} offerte salvate del ${humanDate(ds.refreshedAt)}.`;

export const api = {
  offers: async (params: Record<string, string | number>): Promise<OffersResponse> => {
    if (HAS_BACKEND) {
      try {
        const r = await get<OffersResponse>(`/api/offers?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`);
        return { ...r, offers: validateOffers(r.offers) ?? r.offers };
      } catch { /* backend irraggiungibile: dati locali */ }
    }
    return localOffers(params);
  },
  suggest: async (q: string): Promise<{ suggestions: Suggest[] }> => localSuggest(q),
  categories: async (): Promise<{ atomic: { name: string; macro: string }[]; chains: string[] }> => {
    const ds = await getDataset();
    const map = new Map<string, string>();
    for (const o of ds.offers) map.set(o.atomic, o.macro);
    return {
      atomic: [...map.entries()].map(([name, macro]) => ({ name, macro })),
      chains: [...new Set(ds.offers.map((o) => o.store.chain))].sort(),
    };
  },
  health: async () => {
    const ds = await getDataset();
    return {
      ok: true, mode: ds.origin, offers: ds.offers.length, refreshedAt: ds.refreshedAt,
      failedChains: ds.failedChains, stores: ds.stores?.length ?? 0, flyers: ds.flyers,
    };
  },
  dataset: getDataset,

  /** Test connessione per Impostazioni > Avanzate. */
  testConnection: async (username: string): Promise<{ ok: boolean; message: string }> => {
    const url = githubOffersUrl(username);
    try {
      const res = await fetch(`${url}?t=${Date.now()}`);
      if (!res.ok) return { ok: false, message: `Connessione non riuscita (errore ${res.status}). Controlla il nome utente.` };
      const data = await res.json() as { offers?: unknown };
      const offers = validateOffers(data.offers);
      if (!offers) return { ok: false, message: "File trovato ma non valido." };
      return { ok: true, message: `Connessione riuscita: ${offers.length} offerte trovate.` };
    } catch {
      return { ok: false, message: "Connessione non riuscita. Controlla rete e nome utente." };
    }
  },

  /** Stale-while-revalidate: se sono passate >6h, controlla meta.json e aggiorna in silenzio. */
  maybeAutoRefresh: async (): Promise<boolean> => {
    try {
      const last = Number(localStorage.getItem(LAST_CHECK_KEY) ?? 0);
      if (Date.now() - last < 6 * 3600 * 1000) return false;
      localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
      const ds = await getDataset();
      const metaUrl = githubOffersUrl().replace(/offers\.json$/, "meta.json");
      const res = await fetch(`${metaUrl}?t=${Date.now()}`);
      if (!res.ok) return false;
      const meta = await res.json() as { updatedAt?: string };
      if (meta.updatedAt && meta.updatedAt <= ds.refreshedAt) return false;
      const r = await api.refresh({ city: ds.city || "Roma", lat: 41.9028, lng: 12.4964 });
      return r.ok;
    } catch { return false; }
  },

  refresh: async (body: { city: string; lat: number; lng: number }): Promise<RefreshResult> => {
    const ds = await getDataset();

    if (HAS_BACKEND) {
      try {
        const res = await fetch(`${BASE}/api/refresh`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`API ${res.status}`);
        const r = await res.json() as RefreshResult;
        if (r.ok && r.fetched > 0) {
          const full = await get<OffersResponse>(`/api/offers?lat=${body.lat}&lng=${body.lng}&radius_km=50&sort=best`);
          const offers = validateOffers(full.offers);
          if (offers) {
            const next: DatasetInfo = {
              refreshedAt: r.refreshedAt, source: r.source, city: body.city,
              failedChains: (r.failed ?? []).map(chainName), offers, origin: "backend",
              stores: validateStores(full.stores ?? r.stores),
              flyers: validateFlyers(full.flyers ?? r.flyers),
              coverage: validateCoverage(full.coverage ?? r.coverage),
            };
            current = next; searchIndex = null;
            void saveCache(next);
          }
          return { ...r, failed: (r.failed ?? []).map(chainName) };
        }
        return { ...r, ok: false, failed: [], note: failNote(ds) };
      } catch {
        return {
          ok: false, source: ds.source, mode: ds.origin, fetched: 0, failed: [],
          perChain: [], providersTried: [], refreshedAt: ds.refreshedAt, note: failNote(ds),
        };
      }
    }

    // URL da provare in ordine: override avanzato (se impostato),
    // produzione predefinito, eventuale URL di build. Deduplicati.
    const urls: { url: string; origin: "github" | "hosted-json" }[] = [];
    const seen = new Set<string>();
    for (const [url, origin] of [
      [githubOffersUrl(), "github"],
      [PRODUCTION_OFFERS_URL, "github"],
      [OFFERS_URL, "hosted-json"],
    ] as [string, "github" | "hosted-json"][]) {
      if (url && !seen.has(url)) { seen.add(url); urls.push({ url, origin }); }
    }

    for (const h of urls) {
      try {
        const sep = h.url.includes("?") ? "&" : "?";
        const res = await fetch(`${h.url}${sep}t=${Date.now()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json() as {
          refreshedAt?: string; source?: string; city?: string; offers?: unknown;
          failedChains?: string[]; stores?: unknown; flyers?: unknown; coverage?: unknown;
        };
        const offers = validateOffers(data.offers);
        if (!offers) throw new Error("file vuoto o non valido");
        const next: DatasetInfo = {
          refreshedAt: data.refreshedAt ?? new Date().toISOString(),
          source: data.source ?? "promoqui", city: data.city ?? body.city,
          failedChains: (data.failedChains ?? []).map(chainName), offers, origin: h.origin,
          stores: validateStores(data.stores), flyers: validateFlyers(data.flyers),
          coverage: validateCoverage(data.coverage),
        };
        current = next; searchIndex = null;
        void saveCache(next);
        try { localStorage.setItem(LAST_CHECK_KEY, String(Date.now())); } catch { /* ok */ }
        return {
          ok: true, source: "GitHub", mode: h.origin, fetched: next.offers.length,
          failed: next.failedChains, perChain: [],
          providersTried: [{ name: "offers.json", status: "ok", detail: `${next.offers.length} offerte` }],
          refreshedAt: next.refreshedAt, note: "",
        };
      } catch { /* prova la fonte successiva */ }
    }

    return {
      ok: false, source: ds.source, mode: ds.origin, fetched: 0, failed: [],
      perChain: [], providersTried: [], refreshedAt: ds.refreshedAt, note: failNote(ds),
    };
  },
};

/**
 * Indicazioni: coordinate esatte se il negozio è reale (estimated:false),
 * altrimenti ricerca testuale catena+indirizzo+città (punto stimato).
 */
export const mapsUrl = (o: ApiOffer) => {
  const dest = o.store.estimated === false && Number.isFinite(o.store.lat) && Number.isFinite(o.store.lng)
    ? `${o.store.lat},${o.store.lng}`
    : [o.store.chain, o.store.address, o.store.city].filter(Boolean).join(", ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
};
export { eur, daysLeft } from "./format";
export const shortDate = (iso: string) => humanDate(iso) || iso;
export const shortTime = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  if (d.toDateString() === new Date().toDateString()) {
    return `oggi alle ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`;
  }
  return humanDate(iso);
};
