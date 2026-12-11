// Tipi condivisi tra backend, PWA e (in futuro) Expo.
// Fonte dati reale: PromoQui via backend/scraper — MAI dal browser (CORS/anti-bot).

export type MacroCategory =
  | "Latticini"
  | "Bibite"
  | "Dispensa"
  | "Carne e Pesce"
  | "Ortofrutta"
  | "Surgelati"
  | "Casa"
  | "Igiene";

export const MACRO_CATEGORIES: MacroCategory[] = [
  "Latticini",
  "Bibite",
  "Dispensa",
  "Carne e Pesce",
  "Ortofrutta",
  "Surgelati",
  "Casa",
  "Igiene",
];

export interface AtomicCategory {
  name: string; // es. "Latte", "Ricotta", "Coca-Cola"
  macro: MacroCategory;
  keywords: string[]; // sinonimi / varianti per la ricerca
}

export interface Store {
  id: string;
  chain: string; // es. "Conad"
  name: string; // es. "Conad Via Tiburtina"
  address: string;
  city: string;
  cap: string;
  lat: number;
  lng: number;
  distanceKm?: number; // calcolata rispetto alla posizione utente
}

export interface Offer {
  id: string;
  atomic: string; // Categoria Atomica, es. "Latte"
  macro: MacroCategory;
  product: string; // nome commerciale grezzo dalla fonte
  displayTitle?: string; // titolo pulito senza marca ripetuta, capitalizzazione italiana
  brand: string;
  format: string; // es. "1 L", "500 g", "6x330 ml"
  quantityValue: number; // valore numerico del formato
  quantityUnit: "g" | "kg" | "ml" | "l" | "pz";
  price: number; // prezzo assoluto in €
  oldPrice?: number;
  pricePerUnit: number; // €/kg o €/L
  pricePerUnitLabel: string; // "€/kg" | "€/L" | "€/pz"
  discountPct?: number;
  unitConfidence?: "verified" | "ambiguous" | "piece"; // verified=€/kg-L da peso reale; ambiguous=peso non indicato (es. formaggio al taglio)
  store: Store;
  validFrom: string; // ISO date
  validTo: string; // ISO date — scadenza offerta
  source: "promoqui" | "demo";
  sourceUrl?: string;
}

export interface Location {
  lat: number;
  lng: number;
  label: string; // "GPS — Roma" | "Roma, 00100"
  city?: string;
  cap?: string;
}

export interface SearchFilters {
  q?: string;
  macro?: MacroCategory;
  atomic?: string;
  radiusKm?: number;
  lat?: number;
  lng?: number;
  city?: string;
  cap?: string;
  sort?: "best" | "nearest" | "expiring" | "discount";
  chain?: string;
}

export interface OffersResponse {
  offers: Offer[];
  total: number;
  source: "promoqui" | "demo";
  demo: boolean; // true = dataset fallback, NON dati live
  refreshedAt: string;
  chains: string[];
}

export interface SuggestResponse {
  suggestions: { atomic: string; macro: MacroCategory; count: number }[];
}
