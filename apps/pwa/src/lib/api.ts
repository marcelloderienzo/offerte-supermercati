// Client API — la PWA NON chiama mai PromoQui direttamente (CORS/anti-bot).
// Catena di fonti del refresh, in ordine — UN SOLO stato visibile in UI:
//   1. Backend configurato (VITE_API_URL) -> POST /api/refresh (dati freschi)
//   2. File JSON pubblico (VITE_OFFERS_URL, es. GitHub Pages:
//      https://TUO-UTENTE.github.io/offerte-supermercati/offers.json)
//      -> GET semplice, nessun CORS problematico se servito con header giusti.
//      Se l'URL non è configurato, il livello si salta con motivo esplicito.
//   3. Dati embedded locali (offerte reali PromoQui, snapshot) e/o ultimo
//      dataset buono salvato in localStorage.
// REGOLA: un refresh a 0 offerte NON cancella mai i dati buoni.
import type { EmbeddedData } from "./embedded";

const BASE = import.meta.env.VITE_API_URL ?? "";
export const HAS_BACKEND = BASE.length > 0;
const OFFERS_URL = import.meta.env.VITE_OFFERS_URL ?? "";
export const HAS_OFFERS_URL = OFFERS_URL.length > 0;

export interface ApiOffer {
  id: string; atomic: string; macro: string; product: string; brand: string;
  format: string; price: number; oldPrice?: number; pricePerUnit: number;
  pricePerUnitLabel: string; discountPct?: number;
  store: { id: string; chain: string; name: string; address: string; city: string; cap: string; lat: number; lng: number; distanceKm?: number };
  validFrom: string; validTo: string; source: string; sourceUrl?: string;
}
export interface OffersResponse { offers: ApiOffer[]; total: number; source: string; demo: boolean; refreshedAt: string; chains: string[] }
export interface Suggest { atomic: string; macro: string; count: number }
export interface RefreshResult {
  ok: boolean; source: string; mode: string; fetched: number;
  failed: string[]; perChain: { chain: string; offers: number; error?: string }[];
  providersTried: { name: string; status: string; detail: string }[];
  refreshedAt: string; note: string;
}

/** Un dataset di offerte con la sua provenienza — UN SOLO stato per la UI. */
export interface DatasetInfo {
  refreshedAt: string;
  source: string; // "promoqui" | "shopfully" | "demo" | "embedded"
  origin: "backend" | "hosted-json" | "cache" | "embedded";
  city: string;
  failedChains: string[];
  offers: ApiOffer[];
}

const CACHE_KEY = "offers-cache-v1";

/** Le catene fallite arrivano come stringhe lunghe ("Coop: https://… -> …"):
 *  in UI serve solo il nome, mai l'URL intero. */
const chainName = (f: string) => String(f).split(":")[0].trim();

function saveCache(d: DatasetInfo) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      refreshedAt: d.refreshedAt, source: d.source, city: d.city,
      failedChains: d.failedChains, offers: d.offers,
    }));
  } catch { /* storage pieno/negato: si resta con l'embedded, senza rompere nulla */ }
}

function loadCache(): DatasetInfo | null {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    if (!v) return null;
    const d = JSON.parse(v) as Omit<DatasetInfo, "origin">;
    if (!Array.isArray(d.offers) || !d.offers.length || !d.refreshedAt) return null;
    return { ...d, origin: "cache" };
  } catch { return null; }
}

async function embeddedDataset(): Promise<DatasetInfo> {
  const { EMBEDDED } = await import("./embedded");
  return {
    refreshedAt: EMBEDDED.refreshedAt, source: EMBEDDED.source, city: EMBEDDED.city,
    failedChains: EMBEDDED.failedChains, offers: EMBEDDED.offers, origin: "embedded",
  };
}

// Dataset attivo in memoria (cache > embedded). Il refresh lo sostituisce
// SOLO con un dataset nuovo e non vuoto.
let current: DatasetInfo | null = null;
let currentPromise: Promise<DatasetInfo> | null = null;

export async function getDataset(): Promise<DatasetInfo> {
  if (current) return current;
  if (!currentPromise) {
    currentPromise = (async () => {
      const cached = loadCache();
      if (cached) return cached;
      return embeddedDataset();
    })();
  }
  current = await currentPromise;
  return current;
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
  const q = String(params.q ?? "").toLowerCase();
  const macro = String(params.macro ?? "");
  const atomic = String(params.atomic ?? "");
  const chain = String(params.chain ?? "");
  const sort = (params.sort as "best" | "nearest" | "expiring") ?? "best";
  let list = withDistance(ds.offers, lat, lng).filter((o) => (o.store.distanceKm ?? 999) <= radiusKm);
  if (q) list = list.filter((o) => `${o.atomic} ${o.product} ${o.brand} ${o.macro}`.toLowerCase().includes(q));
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
  const needle = q.toLowerCase().trim();
  const counts = new Map<string, { macro: string; count: number }>();
  for (const o of ds.offers) {
    const words = o.product.toLowerCase().split(/[^a-zàèé]+/);
    if (o.atomic.toLowerCase().includes(needle) || o.brand.toLowerCase().includes(needle) || words.some((w) => w.startsWith(needle))) {
      const cur = counts.get(o.atomic) ?? { macro: o.macro, count: 0 };
      cur.count += 1;
      counts.set(o.atomic, cur);
    }
  }
  return {
    suggestions: [...counts.entries()]
      .map(([atomic, v]) => ({ atomic, macro: v.macro, count: v.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  };
}

export const api = {
  offers: async (params: Record<string, string | number>): Promise<OffersResponse> => {
    if (HAS_BACKEND) {
      try { return await get<OffersResponse>(`/api/offers?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`); }
      catch { /* backend configurato ma non raggiungibile: dati salvati/embedded, non un errore vuoto */ }
    }
    return localOffers(params);
  },
  suggest: async (q: string): Promise<{ suggestions: Suggest[] }> => {
    if (HAS_BACKEND) {
      try { return await get<{ suggestions: Suggest[] }>(`/api/search/suggest?q=${encodeURIComponent(q)}`); }
      catch { /* fallback locale */ }
    }
    return localSuggest(q);
  },
  categories: async (): Promise<{ atomic: { name: string; macro: string }[]; chains: string[] }> => {
    if (HAS_BACKEND) {
      try { return await get<{ atomic: { name: string; macro: string }[]; chains: string[] }>("/api/categories"); }
      catch { /* fallback locale */ }
    }
    const ds = await getDataset();
    const map = new Map<string, string>();
    for (const o of ds.offers) map.set(o.atomic, o.macro);
    return {
      atomic: [...map.entries()].map(([name, macro]) => ({ name, macro })),
      chains: [...new Set(ds.offers.map((o) => o.store.chain))].sort(),
    };
  },
  health: async (): Promise<{ ok: boolean; mode: string; offers: number; refreshedAt: string; failedChains: string[] }> => {
    if (HAS_BACKEND) {
      try { return await get<{ ok: boolean; mode: string; offers: number; refreshedAt: string; failedChains: string[] }>("/api/health"); }
      catch { /* fallback locale */ }
    }
    const ds = await getDataset();
    return { ok: true, mode: ds.origin, offers: ds.offers.length, refreshedAt: ds.refreshedAt, failedChains: ds.failedChains };
  },
  dataset: getDataset,

  refresh: async (body: { city: string; lat: number; lng: number }): Promise<RefreshResult> => {
    const ds = await getDataset();

    // Livello 1 — backend configurato (POST /api/refresh).
    if (HAS_BACKEND) {
      let r: RefreshResult;
      try {
        const res = await fetch(`${BASE}/api/refresh`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`API ${res.status}`);
        r = await res.json() as RefreshResult;
      } catch {
        return {
          ok: false, source: ds.source, mode: ds.origin, fetched: 0, failed: [],
          perChain: [], providersTried: [], refreshedAt: ds.refreshedAt,
          note: `Backend non raggiungibile: restano i dati del ${new Date(ds.refreshedAt).toLocaleDateString("it-IT")} (${ds.offers.length} offerte).`,
        };
      }
      if (r.ok && r.fetched > 0) {
        // Scarica il dataset completo dal backend e salvalo come "ultimo buono".
        try {
          const full = await get<OffersResponse>(`/api/offers?lat=${body.lat}&lng=${body.lng}&radius_km=50&sort=best`);
          if (full.offers.length > 0) {
            const next: DatasetInfo = {
              refreshedAt: r.refreshedAt, source: r.source, city: body.city,
              failedChains: (r.failed ?? []).map(chainName), offers: full.offers, origin: "backend",
            };
            current = next;
            saveCache(next);
          }
        } catch { /* il refresh è riuscito: il dataset in cache resta quello vecchio, non si rompe nulla */ }
        return { ...r, failed: (r.failed ?? []).map(chainName) };
      }
      // Refresh reale a 0 offerte: NON si cancella nulla, UN solo messaggio.
      return {
        ...r, failed: r.failed ?? [],
        note: `Aggiornamento non riuscito — restano i dati del ${new Date(ds.refreshedAt).toLocaleDateString("it-IT")} (${ds.offers.length} offerte).`,
      };
    }

    // Livello 2 — file JSON pubblico (es. GitHub Pages). GET semplice con
    // cache-busting: GitHub Pages mette in cache, il ?t= forza il fresco.
    if (HAS_OFFERS_URL) {
      try {
        const sep = OFFERS_URL.includes("?") ? "&" : "?";
        const res = await fetch(`${OFFERS_URL}${sep}t=${Date.now()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json() as { refreshedAt?: string; source?: string; city?: string; offers?: ApiOffer[]; failedChains?: string[] };
        if (!Array.isArray(data.offers) || data.offers.length === 0) throw new Error("file vuoto o non valido");
        const next: DatasetInfo = {
          refreshedAt: data.refreshedAt ?? new Date().toISOString(),
          source: data.source ?? "promoqui", city: data.city ?? body.city,
          failedChains: (data.failedChains ?? []).map(chainName), offers: data.offers, origin: "hosted-json",
        };
        current = next;
        saveCache(next);
        return {
          ok: true, source: next.source, mode: "hosted-json", fetched: next.offers.length,
          failed: next.failedChains, perChain: [],
          providersTried: [{ name: "offers.json", status: "ok", detail: `${next.offers.length} offerte dal file pubblico` }],
          refreshedAt: next.refreshedAt, note: "",
        };
      } catch (e) {
        return {
          ok: false, source: ds.source, mode: ds.origin, fetched: 0, failed: [],
          perChain: [], providersTried: [{ name: "offers.json", status: "failed", detail: (e as Error).message }],
          refreshedAt: ds.refreshedAt,
          note: `Aggiornamento online non riuscito — restano i dati del ${new Date(ds.refreshedAt).toLocaleDateString("it-IT")} (${ds.offers.length} offerte).`,
        };
      }
    }

    // Livello 3 — nessun aggiornamento online configurato: UN solo messaggio
    // onesto. Niente "refresh a 0 offerte", niente "catene fallite": il
    // refresh non è proprio partito, i dati embedded sono quelli attesi.
    return {
      ok: false, source: ds.source, mode: ds.origin, fetched: 0,
      failed: [], perChain: [], providersTried: [],
      refreshedAt: ds.refreshedAt,
      note: `Dati del ${new Date(ds.refreshedAt).toLocaleDateString("it-IT")} (${ds.offers.length} offerte PromoQui, offline). Aggiornamento giornaliero non ancora configurato: serve il file offers.json pubblico (vedi README, una tantum).`,
    };
  },
};

export const mapsUrl = (o: ApiOffer) =>
  `https://www.google.com/maps/dir/?api=1&destination=${o.store.lat},${o.store.lng}&destination_place_id=${encodeURIComponent(o.store.name)}`;

export function daysLeft(validTo: string): number {
  return Math.max(0, Math.ceil((new Date(validTo).getTime() - Date.now()) / 86400000));
}
export const eur = (n: number) => `€ ${n.toFixed(2).replace(".", ",")}`;

/** Una riga leggibile per la data di un dataset, es. "11/12/2026". */
export const shortDate = (iso: string) => {
  try { return new Date(iso).toLocaleDateString("it-IT"); } catch { return iso; }
};
/** "oggi alle 08:12" se la data è oggi, altrimenti la data breve. */
export const shortTime = (iso: string) => {
  try {
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return `oggi alle ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`;
    }
    return shortDate(iso);
  } catch { return iso; }
};
