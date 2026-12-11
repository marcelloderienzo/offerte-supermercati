// ============================================================================
// ORCHESTRATORE PROVIDER — la soluzione ottimale per il refresh giornaliero.
// Ordine (mai dati inventati, fallback esplicito):
//   Livello 1 — ShopFully Delivery API (ufficiale): volantini + negozi reali
//                con coordinate. Richiede SHOPFULLY_API_KEY autorizzata.
//                Se la chiave manca: livello saltato con motivo esplicito.
//   Livello 2 — PromoQui pubblico (landing + pagine volantino lato server):
//                prezzi per prodotto, funziona OGGI senza chiavi.
//   Livello 3 — seed demo locale: SOLO se 1 e 2 restituiscono 0 offerte.
//                Il server lo dichiara in /api/health (mode=demo) e in UI.
// Fase 2: dopo il refresh le offerte ricevono il negozio OSM reale della
// catena più vicino al centro città (src/stores.ts, data/stores-roma.json);
// senza negozi OSM resta il punto stimato dichiarato (estimated:true).
// Il report include la statistica di copertura (src/coverage.ts).
// Regola anti-fragilità: un refresh che trova 0 offerte NON cancella mai i
// dati buoni già in memoria — il fallback resta attivo e il report lo dice.
// ============================================================================
import { fetchShopfully } from "./shopfully.js";
import { fetchAllChains, CHAIN_SLUGS, normalizeProductKey, type ChainResult } from "../scraper/promoqui.js";
import { loadStores, attachRealStores } from "../stores.js";
import { buildCoverage } from "../coverage.js";
import type { CoverageReport, Offer, Store } from "../../../shared/types.js";

export interface RefreshReport {
  ok: boolean;
  source: "shopfully" | "promoqui" | "demo";
  fetched: number;
  perChain: ChainResult[];
  failed: string[];
  providersTried: { name: string; status: "ok" | "skipped" | "failed" | "empty"; detail: string }[];
  refreshedAt: string;
  note: string;
  stores: number; // negozi OSM reali disponibili
  flyers: number; // volantini attivi usati (somma flyersFetched)
  coverage: CoverageReport;
}

export async function refreshOffers(opts: {
  city?: string; chains?: string[]; lat?: number; lng?: number;
}): Promise<{ offers: Offer[]; report: RefreshReport; stores: Store[] }> {
  const city = opts.city ?? "Roma";
  const chains = opts.chains ?? Object.keys(CHAIN_SLUGS);
  const refreshedAt = new Date().toISOString();
  const providersTried: RefreshReport["providersTried"] = [];
  const failed: string[] = [];
  const stores = loadStores();

  // Livello 1 — ShopFully (ufficiale). Dà volantini+negozi; i prezzi prodotto
  // arrivano solo se l'API li espone per quell'account.
  const sf = await fetchShopfully({ lat: opts.lat, lng: opts.lng, city, chains });
  if (!sf.enabled) {
    providersTried.push({ name: "shopfully", status: "skipped", detail: sf.skippedReason ?? "chiave mancante" });
  } else if (sf.failed.length) {
    providersTried.push({ name: "shopfully", status: "failed", detail: sf.failed.join(" | ") });
    failed.push(...sf.failed);
  } else {
    providersTried.push({
      name: "shopfully",
      status: sf.offers.length ? "ok" : "empty",
      detail: `${sf.brochures.length} volantini, ${sf.stores.length} negozi, ${sf.offers.length} offerte con prezzo`,
    });
  }

  // Livello 2 — PromoQui pubblico (landing + volantini, prezzi per prodotto).
  const pq = await fetchAllChains(chains, city);
  const pqOffers = pq.offers;
  const flyers = pq.perChain.reduce((a, p) => a + p.flyersFetched, 0);
  providersTried.push({
    name: "promoqui",
    status: pqOffers.length ? "ok" : "empty",
    detail: `${pqOffers.length} offerte da ${pq.perChain.filter((p) => p.offers > 0).length}/${pq.perChain.length} catene, ${flyers} volantini attivi`,
  });
  failed.push(...pq.failed);

  const coverage = buildCoverage(pq.perChain, stores, { city, generatedAt: refreshedAt });

  // Unione: ShopFully ha priorità sui negozi (coordinate reali), PromoQui sui prezzi.
  const offers = [...sf.offers, ...pqOffers];
  // De-duplica per catena+prodotto normalizzato+prezzo+validità, tenendo la prima (ShopFully).
  const seen = new Set<string>();
  const deduped = offers.filter((o) => {
    const k = `${o.store.chain}|${normalizeProductKey(o.product)}|${o.price}|${o.validTo}`;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  // Negozio OSM reale più vicino al centro città (o punto stimato dichiarato).
  const withStores = attachRealStores(deduped, stores);

  if (withStores.length > 0) {
    const source = sf.offers.length > 0 ? "shopfully" : "promoqui";
    return {
      offers: withStores,
      stores,
      report: {
        ok: true, source, fetched: withStores.length,
        perChain: pq.perChain,
        failed, providersTried, refreshedAt,
        stores: stores.length, flyers, coverage,
        note: source === "shopfully"
          ? "Dati reali: volantini/negozi da ShopFully Delivery API + prezzi da PromoQui pubblico."
          : `Dati reali da PromoQui pubblico (landing + volantini). Negozi: ${stores.length} reali da OpenStreetMap; senza negozio OSM la posizione è stimata e dichiarata.`,
      },
    };
  }

  // Livello 3 — niente di reale: NON si inventa nulla, si resta in demo.
  return {
    offers: [],
    stores,
    report: {
      ok: false, source: "demo", fetched: 0,
      perChain: pq.perChain, failed, providersTried, refreshedAt,
      stores: stores.length, flyers, coverage,
      note: "Refresh reale a 0 offerte: PromoQui non ha restituito dati strutturati (blocco o markup cambiato) e ShopFully non è configurato. Resta attivo il dataset demo dichiarato — non sono stati inventati valori.",
    },
  };
}
