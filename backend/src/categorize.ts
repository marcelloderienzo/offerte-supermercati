// Pipeline di normalizzazione a 3 livelli:
// Macrocategoria -> Categoria Atomica -> Dettaglio Prodotto.
// Pura, testabile, senza I/O: stessa logica usata da scraper e API.
import type { MacroCategory, Offer, AtomicCategory } from "../../shared/types.js";

export const ATOMIC_CATALOG: AtomicCategory[] = [
  { name: "Latte", macro: "Latticini", keywords: ["latte", "uht", "latte intero", "latte scremato"] },
  { name: "Ricotta", macro: "Latticini", keywords: ["ricotta"] },
  { name: "Mozzarella", macro: "Latticini", keywords: ["mozzarella", "fior di latte"] },
  { name: "Yogurt", macro: "Latticini", keywords: ["yogurt"] },
  { name: "Burro", macro: "Latticini", keywords: ["burro"] },
  { name: "Parmigiano", macro: "Latticini", keywords: ["parmigiano", "grana", "parmigiano reggiano"] },
  { name: "Coca-Cola", macro: "Bibite", keywords: ["coca-cola", "coca cola", "cola"] },
  { name: "Fanta", macro: "Bibite", keywords: ["fanta", "aranciata"] },
  { name: "Acqua", macro: "Bibite", keywords: ["acqua", "acqua minerale", "acqua naturale", "acqua frizzante"] },
  { name: "Succo", macro: "Bibite", keywords: ["succo", "succo di frutta", "nettare"] },
  { name: "Birra", macro: "Bibite", keywords: ["birra"] },
  { name: "Pasta", macro: "Dispensa", keywords: ["pasta", "spaghetti", "penne", "fusilli"] },
  { name: "Olio EVO", macro: "Dispensa", keywords: ["olio", "olio evo", "olio extravergine", "olio di oliva"] },
  { name: "Riso", macro: "Dispensa", keywords: ["riso"] },
  { name: "Farina", macro: "Dispensa", keywords: ["farina"] },
  { name: "Passata", macro: "Dispensa", keywords: ["passata", "pomodoro", "polpa"] },
  { name: "Caffè", macro: "Dispensa", keywords: ["caffè", "caffe", "caffè macinato"] },
  { name: "Zucchero", macro: "Dispensa", keywords: ["zucchero"] },
  { name: "Pollo", macro: "Carne e Pesce", keywords: ["pollo", "petto di pollo", "cosce di pollo"] },
  { name: "Manzo", macro: "Carne e Pesce", keywords: ["manzo", "bovino", "fettine", "macinato"] },
  { name: "Salmone", macro: "Carne e Pesce", keywords: ["salmone"] },
  { name: "Prosciutto", macro: "Carne e Pesce", keywords: ["prosciutto", "prosciutto cotto", "prosciutto crudo"] },
  { name: "Mele", macro: "Ortofrutta", keywords: ["mele", "mela"] },
  { name: "Banane", macro: "Ortofrutta", keywords: ["banane", "banana"] },
  { name: "Pomodori", macro: "Ortofrutta", keywords: ["pomodori", "pomodoro", "ciliegino"] },
  { name: "Patate", macro: "Ortofrutta", keywords: ["patate", "patata"] },
  { name: "Insalata", macro: "Ortofrutta", keywords: ["insalata", "lattuga"] },
  { name: "Arance", macro: "Ortofrutta", keywords: ["arance", "arancia"] },
  { name: "Pizza surgelata", macro: "Surgelati", keywords: ["pizza surgelata", "pizza"] },
  { name: "Gelato", macro: "Surgelati", keywords: ["gelato"] },
  { name: "Verdure surgelate", macro: "Surgelati", keywords: ["verdure surgelate", "piselli surgelati"] },
  { name: "Detersivo", macro: "Casa", keywords: ["detersivo", "detersivo lavatrice", "detersivo piatti"] },
  { name: "Carta igienica", macro: "Casa", keywords: ["carta igienica", "carta igienica rotoli"] },
  { name: "Shampoo", macro: "Igiene", keywords: ["shampoo"] },
  { name: "Dentifricio", macro: "Igiene", keywords: ["dentifricio"] },
  { name: "Sapone", macro: "Igiene", keywords: ["sapone", "sapone liquido"] },
];

export function categorize(text: string): { atomic: string; macro: MacroCategory } | null {
  const t = text.toLowerCase();
  // Match più lungo vince (es. "prosciutto crudo" prima di "prosciutto" generico è uguale,
  // ma "olio extravergine" deve vincere su "olio").
  let best: AtomicCategory | null = null;
  let bestLen = 0;
  for (const a of ATOMIC_CATALOG) {
    for (const kw of a.keywords) {
      if (t.includes(kw) && kw.length > bestLen) { best = a; bestLen = kw.length; }
    }
  }
  return best ? { atomic: best.name, macro: best.macro } : null;
}

/** "500 g" | "1 L" | "6x330 ml" | "1,5 kg" -> {value, unit} in unità base (g/ml/pz). */
export function parseQuantity(format: string): { value: number; unit: "g" | "kg" | "ml" | "l" | "pz" } {
  const f = format.toLowerCase().replace(",", ".").trim();
  const multi = f.match(/^(\d+)\s*x\s*([\d.]+)\s*(ml|l|g|kg)\b/);
  if (multi) {
    const n = Number(multi[1]);
    const v = Number(multi[2]);
    const u = multi[3] as "ml" | "l" | "g" | "kg";
    return { value: n * v, unit: u };
  }
  const m = f.match(/([\d.]+)\s*(kg|g|ml|l)\b/);
  if (m) return { value: Number(m[1]), unit: m[2] as "kg" | "g" | "ml" | "l" };
  const pz = f.match(/(\d+)\s*(pz|pezzi|rotoli|panni)/);
  if (pz) return { value: Number(pz[1]), unit: "pz" };
  return { value: 1, unit: "pz" };
}

/** Prezzo normalizzato: €/kg per solidi, €/L per liquidi, €/pz altrimenti. */
export function pricePerUnit(price: number, format: string): { value: number; label: string } {
  const { value, unit } = parseQuantity(format);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  if (unit === "kg") return { value: round2(price / value), label: "€/kg" };
  if (unit === "g") return { value: round2((price / value) * 1000), label: "€/kg" };
  if (unit === "l") return { value: round2(price / value), label: "€/L" };
  if (unit === "ml") return { value: round2((price / value) * 1000), label: "€/L" };
  return { value: round2(price / value), label: "€/pz" };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Migliore offerta = prezzo normalizzato più basso (a parità, più vicina). */
export function bestOffer(offers: Offer[]): Offer | null {
  if (!offers.length) return null;
  return [...offers].sort((a, b) =>
    a.pricePerUnit !== b.pricePerUnit
      ? a.pricePerUnit - b.pricePerUnit
      : (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999),
  )[0];
}

export function sortOffers(offers: Offer[], sort: "best" | "nearest" | "expiring"): Offer[] {
  const list = [...offers];
  if (sort === "nearest") return list.sort((a, b) => (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999));
  if (sort === "expiring") return list.sort((a, b) => a.validTo.localeCompare(b.validTo));
  return list.sort((a, b) => a.pricePerUnit - b.pricePerUnit);
}
