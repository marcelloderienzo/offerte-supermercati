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
  | "Igiene"
  | "Elettronica";

export const MACRO_CATEGORIES: MacroCategory[] = [
  "Latticini",
  "Bibite",
  "Dispensa",
  "Carne e Pesce",
  "Ortofrutta",
  "Surgelati",
  "Casa",
  "Igiene",
  "Elettronica",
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
  estimated?: boolean; // true = punto stimato vicino al centro città (coordinate NON del negozio)
  source?: string; // "osm" = negozio reale OpenStreetMap; "estimated" = punto stimato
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
  stores?: Store[]; // negozi reali OSM (source:"osm", estimated:false), se disponibili
  flyers?: number; // volantini attivi usati nell'ultimo refresh
}

// --- Statistica di copertura (Fase 2): quante offerte grezze viste nelle
// fonti lette sono state caricate, e perché le altre sono state scartate.
// "discovered" = prodotti grezzi visti nelle pagine scaricate, NON un totale
// reale PromoQui (che non conosciamo e non inventiamo).
export interface DiscardReasons {
  nonRiconosciuto: number; // categorizzazione fallita (fuori catalogo)
  prezzoMancante: number;
  duplicato: number;
  volantinoScaduto: number; // gib in volantini scaduti scaricati e scartati
  altro: number; // volantini futuri, cap superati, ecc.
}

export interface ChainCoverage {
  chain: string;
  sector: "supermercati" | "elettronica";
  status: "ok" | "parziale" | "fallita";
  discovered: number;
  loaded: number;
  discarded: number; // discovered - loaded
  reasons: DiscardReasons;
  reason: string; // spiegazione in italiano semplice
  flyersFound: number;
  flyersFetched: number; // scaricati e attivi (usati)
  flyersExpired: number;
  stores: number; // negozi OSM reali della catena
  lastOkAt: string | null; // ora del refresh se loaded > 0
  previousLoaded: number | null;
  delta: number | null;
}

export interface CoverageReport {
  generatedAt: string;
  city: string;
  totals: {
    discovered: number;
    loaded: number;
    discarded: number;
    duplicates: number; // duplicati rimossi (non sono una perdita)
    uniqueDiscovered: number; // discovered - duplicates
    coveragePct: number; // loaded/uniqueDiscovered * 100
    chainsOk: number;
    chainsPartial: number;
    chainsFailed: number;
    flyers: number;
  };
  previous: { loaded: number; delta: number; previousAt: string | null } | null;
  byChain: ChainCoverage[];
}

export interface SuggestResponse {
  suggestions: { atomic: string; macro: MacroCategory; count: number }[];
}
