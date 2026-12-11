// Dati embedded OFFLINE — offerte REALI da PromoQui pubblico, snapshot reale (vedi refreshedAt nel JSON).
// Copia di docs/offers.json: l'APK sul telefono non può parlare con
// localhost:3001. NON sono dati demo/inventati: snapshot reale di quella data.
// Per dati freschi: GitHub Actions aggiorna docs/offers.json ogni mattina
// (~06:30 Roma in inverno / 05:30 UTC) e l'app lo scarica in background
// da GitHub Pages (URL di produzione predefinito) — vedi lib/api.ts.
import raw from "../data/offers-embedded.json";
import type { ApiOffer, ApiStore, Coverage } from "./api";

export interface EmbeddedData {
  refreshedAt: string;
  source: string;
  city: string;
  generatedAt: string;
  failedChains: string[];
  note: string;
  offers: ApiOffer[];
  /** Negozi reali OpenStreetMap (Fase 2); assenti negli snapshot vecchi. */
  stores?: ApiStore[];
  /** Numero di volantini da cui provengono le offerte, se noto. */
  flyers?: number;
  /** Statistica di copertura; assente negli snapshot vecchi. */
  coverage?: Coverage | null;
}

export const EMBEDDED = raw as unknown as EmbeddedData;

/** Distanza in km (Haversine) — calcolata lato client dal GPS. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const round1 = (km: number) => Math.round(km * 10) / 10;

/** Chiave catena normalizzata: "Tuodì" e "tuodi" sono la stessa catena. */
export const chainKey = (chain: string) =>
  String(chain ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

export interface NearestStore { store: ApiStore; distanceKm: number }

/**
 * Negozio reale più vicino per catena, calcolato UNA volta per catena:
 * raggruppa i negozi per catena e tiene solo il più vicino all'utente.
 * Con ~600 negozi e ~12 catene sono ~600 haversine totali, non
 * offerte×negozi. I negozi marcati estimated:true non sono "reali".
 */
export function nearestByChain(stores: ApiStore[], lat: number, lng: number): Map<string, NearestStore> {
  const best = new Map<string, NearestStore>();
  for (const s of stores ?? []) {
    if (!s || s.estimated === true || !Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    const key = chainKey(s.chain);
    if (!key) continue;
    const distanceKm = round1(haversineKm(lat, lng, s.lat, s.lng));
    const cur = best.get(key);
    if (!cur || distanceKm < cur.distanceKm) best.set(key, { store: s, distanceKm });
  }
  return best;
}

// Cache per nearestDistanceKm chiamato in loop (App macroCounts):
// stessa lista negozi + stessa posizione => riusa la mappa per catena.
const nearestCache = new WeakMap<ApiStore[], { lat: number; lng: number; map: Map<string, NearestStore> }>();

/**
 * Distanza dal negozio reale più vicino della catena dell'offerta;
 * se la catena non ha negozi reali noti, distanza dal punto dell'offerta.
 */
export function nearestDistanceKm(offer: ApiOffer, lat: number, lng: number, stores: ApiStore[] = []): number {
  if (stores.length) {
    let hit = nearestCache.get(stores);
    if (!hit || hit.lat !== lat || hit.lng !== lng) {
      hit = { lat, lng, map: nearestByChain(stores, lat, lng) };
      nearestCache.set(stores, hit);
    }
    const near = hit.map.get(chainKey(offer.store.chain));
    if (near) return near.distanceKm;
  }
  return round1(haversineKm(lat, lng, offer.store.lat, offer.store.lng));
}

/**
 * Aggiunge distanceKm a ogni offerta usando il negozio reale più vicino
 * della stessa catena (store sostituito con quello reale, estimated:false).
 * Senza negozi reali per la catena resta il punto originale dell'offerta,
 * marcato estimated:true (se non già marcato dal backend).
 */
export function withDistance(list: ApiOffer[], lat: number, lng: number, stores: ApiStore[] = []): ApiOffer[] {
  const nearest = stores.length ? nearestByChain(stores, lat, lng) : null;
  return list.map((o) => {
    const near = nearest?.get(chainKey(o.store.chain));
    if (near) {
      // Catena con la grafia dell'offerta, resto dal negozio reale.
      return { ...o, store: { ...near.store, chain: o.store.chain, distanceKm: near.distanceKm, estimated: false } };
    }
    return {
      ...o,
      store: {
        ...o.store,
        distanceKm: round1(haversineKm(lat, lng, o.store.lat, o.store.lng)),
        estimated: o.store.estimated ?? true,
      },
    };
  });
}

export function sortOffers(list: ApiOffer[], sort: "best" | "nearest" | "expiring" | "discount"): ApiOffer[] {
  const arr = [...list];
  const verified = (o: ApiOffer) =>
    o.unitConfidence ? o.unitConfidence === "verified" : o.pricePerUnitLabel === "\u20ac/kg" || o.pricePerUnitLabel === "\u20ac/L";
  if (sort === "nearest") return arr.sort((a, b) => (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999) || a.price - b.price);
  if (sort === "expiring") return arr.sort((a, b) => (a.validTo || "9999").localeCompare(b.validTo || "9999") || a.price - b.price);
  if (sort === "discount") return arr.sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0) || a.price - b.price);
  // Più conveniente: prima €/kg e €/L verificati, poi pezzi/peso non indicato.
  return arr.sort((a, b) => {
    const va = verified(a), vb = verified(b);
    if (va !== vb) return va ? -1 : 1;
    if (va && vb) return a.pricePerUnit - b.pricePerUnit || (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999);
    return a.price - b.price || (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999);
  });
}
