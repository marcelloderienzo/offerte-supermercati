// Backend API — endpoint puliti, nessuna logica di scraping qui dentro:
// lo scraping vive in src/scraper/promoqui.ts, l'API ufficiale in
// src/providers/shopfully.ts, l'orchestrazione in src/providers/index.ts.
// Modalità: il refresh prova SEMPRE i dati reali (livello 1 ShopFully se
// configurato, livello 2 PromoQui pubblico); il seed demo resta SOLO se
// il refresh reale trova 0 offerte, e viene dichiarato come demo.
// PROMOQUI_ENABLED=false disattiva il livello 2 (solo demo).
import express from "express";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { haversineKm, sortOffers, ATOMIC_CATALOG } from "./categorize.js";
import { CHAIN_SLUGS } from "./scraper/promoqui.js";
import { refreshOffers, type RefreshReport } from "./providers/index.js";
import { shopfullyConfig } from "./providers/shopfully.js";
import { loadStores } from "./stores.js";
import type { Offer, OffersResponse, Store } from "../../shared/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3001);
const ROMA = { lat: 41.9028, lng: 12.4964 };

function findSeed(): string {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const p = join(dir, "data/seed-offers.json");
    if (existsSync(p)) return p;
    dir = join(dir, "..");
  }
  throw new Error("data/seed-offers.json non trovato");
}
const seedOffers: Offer[] = JSON.parse(readFileSync(findSeed(), "utf-8"));
let offers: Offer[] = seedOffers;
let currentSource: "demo" | "promoqui" | "shopfully" = "demo";
let refreshedAt = new Date().toISOString();
let failedChains: string[] = [];
let lastRefresh: RefreshReport | null = null;
let realStores: Store[] = loadStores(); // negozi OSM reali (data/stores-roma.json)

const app = express();
app.use(express.json());
app.use((_, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  next();
});

function withDistance(list: Offer[], lat: number, lng: number): Offer[] {
  return list.map((o) => ({
    ...o,
    store: { ...o.store, distanceKm: Math.round(haversineKm(lat, lng, o.store.lat, o.store.lng) * 10) / 10 },
  }));
}

app.get("/api/health", (_req, res) => {
  const sf = shopfullyConfig();
  res.json({
    ok: true,
    mode: currentSource, // "demo" | "promoqui" | "shopfully"
    offers: offers.length, refreshedAt, failedChains, stores: realStores.length,
    providers: {
      shopfully: sf.enabled ? "configured" : `missing-key: ${sf.reason}`,
      promoqui: process.env.PROMOQUI_ENABLED === "false" ? "disabled" : "enabled",
    },
    lastRefresh,
  });
});

app.get("/api/categories", (_req, res) => {
  res.json({ atomic: ATOMIC_CATALOG, chains: Object.keys(CHAIN_SLUGS) });
});

app.get("/api/offers", (req, res) => {
  const lat = Number(req.query.lat ?? ROMA.lat);
  const lng = Number(req.query.lng ?? ROMA.lng);
  const radiusKm = Number(req.query.radius_km ?? 10);
  const q = String(req.query.q ?? "").toLowerCase();
  const macro = String(req.query.macro ?? "");
  const atomic = String(req.query.atomic ?? "");
  const chain = String(req.query.chain ?? "");
  const sort = (req.query.sort as "best" | "nearest" | "expiring" | "discount") ?? "best";
  const city = String(req.query.city ?? "Roma");
  const cap = String(req.query.cap ?? "");

  let list = withDistance(offers, lat, lng).filter((o) => (o.store.distanceKm ?? 999) <= radiusKm);
  if (q) list = list.filter((o) => `${o.atomic} ${o.product} ${o.brand} ${o.macro}`.toLowerCase().includes(q));
  if (macro) list = list.filter((o) => o.macro === macro);
  if (atomic) list = list.filter((o) => o.atomic.toLowerCase() === atomic.toLowerCase());
  if (chain) list = list.filter((o) => o.store.chain.toLowerCase() === chain.toLowerCase());
  void city; void cap;

  const sorted = sortOffers(list, sort);
  const body: OffersResponse = {
    offers: sorted,
    total: sorted.length,
    source: currentSource === "demo" ? "demo" : "promoqui",
    demo: currentSource === "demo",
    refreshedAt,
    chains: [...new Set(sorted.map((o) => o.store.chain))].sort(),
    // Negozio OSM reali (tutti, con distanza dal punto richiesto) e volantini
    // attivi dell'ultimo refresh: campi aggiuntivi, client esistenti ok.
    stores: realStores.map((st) => ({ ...st, distanceKm: Math.round(haversineKm(lat, lng, st.lat, st.lng) * 10) / 10 })),
    flyers: lastRefresh?.flyers ?? 0,
  };
  res.json(body);
});

app.get("/api/search/suggest", (req, res) => {
  const q = String(req.query.q ?? "").toLowerCase().trim();
  if (!q) return res.json({ suggestions: [] });
  const counts = new Map<string, number>();
  for (const o of offers) {
    const words = o.product.toLowerCase().split(/[^a-zàèé]+/);
    if (o.atomic.toLowerCase().includes(q) || o.brand.toLowerCase().includes(q) || words.some((w) => w.startsWith(q))) {
      counts.set(o.atomic, (counts.get(o.atomic) ?? 0) + 1);
    }
  }
  const suggestions = [...counts.entries()]
    .map(([atomic, count]) => ({ atomic, macro: ATOMIC_CATALOG.find((a) => a.name === atomic)?.macro ?? "Dispensa", count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  res.json({ suggestions });
});

app.get("/api/stores", (req, res) => {
  const lat = Number(req.query.lat ?? ROMA.lat);
  const lng = Number(req.query.lng ?? ROMA.lng);
  const radiusKm = Number(req.query.radius_km ?? 10);
  const map = new Map<string, Store>();
  for (const st of realStores) {
    const d = haversineKm(lat, lng, st.lat, st.lng);
    if (d <= radiusKm) map.set(st.id, { ...st, distanceKm: Math.round(d * 10) / 10 });
  }
  for (const o of offers) {
    const d = haversineKm(lat, lng, o.store.lat, o.store.lng);
    if (d <= radiusKm && !map.has(o.store.id)) map.set(o.store.id, { ...o.store, distanceKm: Math.round(d * 10) / 10 });
  }
  res.json({ stores: [...map.values()].sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0)) });
});

// POST /api/refresh — il tasto "Aggiorna" della PWA.
// Prova livello 1 (ShopFully) + livello 2 (PromoQui pubblico). Se trova 0
// offerte reali, NON cancella i dati buoni: resta il dataset attivo
// (demo se non ce ne sono di reali) e lo dichiara nel report.
app.post("/api/refresh", async (req, res) => {
  const city = String((req.body as { city?: string })?.city ?? "Roma");
  const chains = ((req.body as { chains?: string[] })?.chains ?? Object.keys(CHAIN_SLUGS)) as string[];
  const lat = Number((req.body as { lat?: number })?.lat ?? ROMA.lat);
  const lng = Number((req.body as { lng?: number })?.lng ?? ROMA.lng);
  const { offers: fresh, report, stores } = await refreshOffers({ city, chains, lat, lng });
  if (stores.length) realStores = stores;
  lastRefresh = report;
  if (report.ok && fresh.length) {
    offers = fresh;
    currentSource = report.source;
    refreshedAt = report.refreshedAt;
  }
  failedChains = report.failed;
  res.json({
    ok: report.ok,
    source: report.ok ? report.source : currentSource,
    mode: currentSource,
    fetched: report.fetched,
    failed: report.failed,
    perChain: report.perChain,
    stores: report.stores,
    flyers: report.flyers,
    coverage: report.coverage,
    providersTried: report.providersTried,
    refreshedAt,
    note: report.note,
  });
});

app.listen(PORT, () => {
  console.log(`Offerte backend in ascolto su http://localhost:${PORT} — modalità iniziale: DEMO (seed locale, finché il primo refresh reale non riesce)`);
});
