// Dati embedded OFFLINE — offerte REALI da PromoQui pubblico, snapshot reale (vedi refreshedAt nel JSON).
// Copia di docs/offers.json: l'APK sul telefono non può parlare con
// localhost:3001. NON sono dati demo/inventati: snapshot reale di quella data.
// Per dati freschi: GitHub Actions aggiorna docs/offers.json ogni mattina
// (~06:30 Roma in inverno / 05:30 UTC) e l'app lo scarica in background
// da GitHub Pages (URL di produzione predefinito) — vedi lib/api.ts.
import raw from "../data/offers-embedded.json";
import type { ApiOffer } from "./api";

export interface EmbeddedData {
  refreshedAt: string;
  source: string;
  city: string;
  generatedAt: string;
  failedChains: string[];
  note: string;
  offers: ApiOffer[];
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

export function withDistance(list: ApiOffer[], lat: number, lng: number): ApiOffer[] {
  return list.map((o) => ({
    ...o,
    store: { ...o.store, distanceKm: Math.round(haversineKm(lat, lng, o.store.lat, o.store.lng) * 10) / 10 },
  }));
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
