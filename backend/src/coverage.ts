// Statistica di copertura (Fase 2): aggregazione pura, testabile.
// "discovered" = prodotti grezzi visti nelle pagine scaricate dalle fonti
// lette (landing + volantini), NON un totale reale PromoQui: quello non lo
// conosciamo e non lo inventiamo. discarded = discovered - loaded, con
// breakdown dei motivi raccolto dallo scraper.
import type { ChainCoverage, CoverageReport, Store } from "../../shared/types.js";
import type { ChainResult } from "./scraper/promoqui.js";

export interface PreviousMeta {
  count?: number;
  updatedAt?: string;
  coverage?: CoverageReport;
}

/**
 * Costruisce il report di copertura da perChain (scraper) + negozi OSM.
 * previousMeta = meta.json precedente (letto PRIMA di sovrascriverlo):
 * totale precedente da meta.count, per-catena da meta.coverage.byChain
 * se esiste (altrimenti previousLoaded/delta restano null, non inventati).
 */
export function buildCoverage(
  perChain: ChainResult[],
  stores: Store[],
  opts: { city?: string; generatedAt?: string; previousMeta?: PreviousMeta | null } = {},
): CoverageReport {
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const city = opts.city ?? "Roma";
  const prev = opts.previousMeta ?? null;
  const prevByChain = new Map<string, number>();
  for (const c of prev?.coverage?.byChain ?? []) prevByChain.set(c.chain, c.loaded);

  const storesByChain = new Map<string, number>();
  for (const s of stores) storesByChain.set(s.chain, (storesByChain.get(s.chain) ?? 0) + 1);

  const byChain: ChainCoverage[] = perChain.map((p) => {
    const previousLoaded = prevByChain.has(p.chain) ? prevByChain.get(p.chain)! : null;
    return {
      chain: p.chain,
      sector: p.sector,
      status: p.status,
      discovered: p.rawProducts,
      loaded: p.offers,
      discarded: p.discarded,
      reasons: p.reasons,
      reason: p.reason,
      flyersFound: p.flyersFound,
      flyersFetched: p.flyersFetched,
      flyersExpired: p.flyersExpired,
      stores: storesByChain.get(p.chain) ?? 0,
      lastOkAt: p.lastOkAt,
      previousLoaded,
      delta: previousLoaded === null ? null : p.offers - previousLoaded,
    };
  });

  const discovered = byChain.reduce((a, c) => a + c.discovered, 0);
  const loaded = byChain.reduce((a, c) => a + c.loaded, 0);
  const duplicates = byChain.reduce((a, c) => a + (c.reasons.duplicato ?? 0), 0);
  const uniqueDiscovered = Math.max(loaded, discovered - duplicates);
  return {
    generatedAt,
    city,
    totals: {
      discovered,
      loaded,
      discarded: discovered - loaded,
      duplicates,
      uniqueDiscovered,
      // Copertura sui prodotti unici: i duplicati (stesso prodotto in più
      // volantini) non sono una perdita e non abbassano la percentuale.
      coveragePct: uniqueDiscovered > 0 ? Math.round((loaded / uniqueDiscovered) * 1000) / 10 : 0,
      chainsOk: byChain.filter((c) => c.status === "ok").length,
      chainsPartial: byChain.filter((c) => c.status === "parziale").length,
      chainsFailed: byChain.filter((c) => c.status === "fallita").length,
      flyers: byChain.reduce((a, c) => a + c.flyersFetched, 0),
    },
    previous: prev && typeof prev.count === "number"
      ? { loaded: prev.count, delta: loaded - prev.count, previousAt: prev.updatedAt ?? null }
      : null,
    byChain,
  };
}
