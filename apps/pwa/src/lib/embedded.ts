// Dati embedded OFFLINE — offerte REALI da PromoQui pubblico, refresh del
// 10/12/2026 ore 23:03 UTC (64 offerte, 9/12 catene; Coop/Tuodì/Aldi a 0).
// Generato da backend/scripts/publish-offers.mjs --also-embedded e copiato qui
// perché l'APK sul telefono non può parlare con localhost:3001.
// NON sono dati demo/inventati: sono lo snapshot reale di quella data.
// Per dati freschi serve il backend online (VITE_API_URL) — vedi lib/api.ts.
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

export function sortOffers(list: ApiOffer[], sort: "best" | "nearest" | "expiring"): ApiOffer[] {
  const arr = [...list];
  if (sort === "nearest") return arr.sort((a, b) => (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999));
  if (sort === "expiring")
    return arr.sort((a, b) => new Date(a.validTo).getTime() - new Date(b.validTo).getTime());
  return arr.sort((a, b) => a.pricePerUnit - b.pricePerUnit);
}
