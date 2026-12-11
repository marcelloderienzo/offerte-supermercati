// Parser quantità/formato con fiducia esplicita.
// Regola d'oro: il peso si usa SOLO se scritto nella fonte (titolo, formato
// o campi grezzi). Mai inventato. Se un formaggio/salume al taglio costa
// poco e il peso non è indicato, è quasi certamente prezzo all'etto:
// unitConfidence "ambiguous", fuori dall'ordinamento €/kg-L omogeneo.

export type UnitConfidence = "verified" | "ambiguous" | "piece";

export interface QuantityResult {
  value: number; // in unità base dichiarata da unit
  unit: "g" | "kg" | "ml" | "l" | "pz";
  formatLabel: string; // es. "6 × 330 ml", "500 g", "all'etto (100 g)", "Peso non indicato"
  confidence: UnitConfidence;
  pricePerUnit: number;
  pricePerUnitLabel: "€/kg" | "€/L" | "€/pz";
}

const num = (s: string) => Number(s.replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtNum = (n: number) => String(n).replace(".", ",");

// Prodotti venduti tipicamente al taglio/etto in gastronomia.
const BY_WEIGHT_HINTS = [
  "grana", "parmigiano", "prosciutto", "salame", "mortadella", "speck",
  "bresaola", "pancetta", "coppa", "culatello", "formaggio", "pecorino",
  "gorgonzola", "taleggio", "fontina", "asiago", "provolone", "scamorza",
  "feta", "roast beef", "porchetta", "arista", "lonza",
];

function toBase(v: number, u: string): { value: number; unit: "g" | "kg" | "ml" | "l" } {
  const unit = u.toLowerCase();
  if (unit === "kg") return { value: v, unit: "kg" };
  if (unit === "g" || unit === "gr" || unit === "grammi") return { value: v, unit: "g" };
  if (unit === "hg" || unit === "etti" || unit === "etto") return { value: v * 100, unit: "g" };
  if (unit === "l" || unit === "lt" || unit === "litro" || unit === "litri") return { value: v, unit: "l" };
  if (unit === "cl") return { value: v * 10, unit: "ml" };
  return { value: v, unit: "ml" }; // ml
}

function ppu(price: number, value: number, unit: string): { pricePerUnit: number; pricePerUnitLabel: "€/kg" | "€/L" | "€/pz" } {
  if (unit === "kg") return { pricePerUnit: round2(price / value), pricePerUnitLabel: "€/kg" };
  if (unit === "g") return { pricePerUnit: round2((price / value) * 1000), pricePerUnitLabel: "€/kg" };
  if (unit === "l") return { pricePerUnit: round2(price / value), pricePerUnitLabel: "€/L" };
  if (unit === "ml") return { pricePerUnit: round2((price / value) * 1000), pricePerUnitLabel: "€/L" };
  return { pricePerUnit: round2(price / value), pricePerUnitLabel: "€/pz" };
}

const UNIT_RE = "(kg|gr|grammi|hg|g|ml|cl|lt|litri|litro|l)";

// --- Elettronica (Fase 2) ---------------------------------------------------
// Per TV/smartphone/elettrodomestici il €/kg-L NON ha senso (una lavatrice
// "8 kg" è il carico, un frigo "320 L" è la capacità): pricePerUnit = prezzo,
// label €/pz, confidence "piece". Il formatLabel riporta SOLO specifiche
// scritte nella fonte (55", 4K, 512 GB, 2000 W, 320 L...), mai inventate.
const ELECTRONICS_HINTS = [
  "tv", "televisore", "smartphone", "iphone", "notebook", "laptop", "macbook",
  "tablet", "ipad", "frigorifero", "congelatore", "lavatrice", "lavasciuga",
  "asciugatrice", "forno da incasso", "forno elettrico", "microonde",
  "piano cottura", "lavastoviglie", "aspirapolvere", "cuffie", "auricolari",
  "console", "playstation", "ps5", "xbox", "stampante", "climatizzatore",
  "condizionatore", "monitor", "smartwatch", "fotocamera", "soundbar",
  "friggitrice", "elettrodomestic", "elettronica",
];

/** Specifiche elettronica dalla fonte, o null se il prodotto non è elettronica. */
export function parseElectronicsSpec(texts: (string | undefined | null)[], price = 0, productText = ""): QuantityResult | null {
  const joined = texts.filter(Boolean).join(" · ");
  const t = ` ${joined.toLowerCase()} `;
  const prod = ` ${productText.toLowerCase()} `;
  const inches = t.match(/(\d{2,3})\s*(?:"|″|''|pollici\b|inch\b)/);
  const storage = [...t.matchAll(/(\d+)\s*(gb|tb)\b/g)].slice(0, 2);
  const hinted = ELECTRONICS_HINTS.some((h) => prod.includes(h) || t.includes(h));
  // Pollici/GB/TB non esistono negli alimentari: bastano da soli.
  if (!hinted && !inches && storage.length === 0) return null;

  const specs: string[] = [];
  if (inches) specs.push(`${inches[1]}"`);
  for (const [label, re] of [["8K", /\b8k\b/], ["4K", /\b4k\b/], ["OLED", /\boled\b/], ["QLED", /\bqled\b/], ["Full HD", /full\s*hd/], ["UHD", /\buhd\b/]] as [string, RegExp][]) {
    if (re.test(t)) specs.push(label);
  }
  for (const m of storage) specs.push(`${m[1]} ${m[2].toUpperCase()}`);
  const watts = t.match(/(\d{2,4})\s*w\b/);
  if (watts) specs.push(`${watts[1]} W`);
  const btu = t.match(/(\d{4,5})\s*btu\b/);
  if (btu) specs.push(`${btu[1]} BTU`);
  if (/(frigorifero|congelatore|frigo)/.test(t)) {
    const litres = t.match(/(\d{2,4})\s*(?:litri|l)\b/);
    if (litres && Number(litres[1]) > 50) specs.push(`${litres[1]} L`);
  }
  if (/(lavatrice|lavasciuga|asciugatrice)/.test(t)) {
    const load = t.match(/(\d{1,2}(?:[.,]\d)?)\s*kg\b/);
    if (load) specs.push(`${load[1].replace(".", ",")} kg carico`);
    const rpm = t.match(/(\d{3,4})\s*giri\b/);
    if (rpm) specs.push(`${rpm[1]} giri`);
  }
  const energyClass = t.match(/classe(?:\s+energetica)?\s*[:\-]?\s*([a-g])\b/);
  if (energyClass) specs.push(`Classe ${energyClass[1].toUpperCase()}`);

  return {
    value: 1, unit: "pz",
    formatLabel: specs.length ? specs.join(" · ") : "1 pz",
    confidence: "piece",
    pricePerUnit: round2(price), pricePerUnitLabel: "€/pz",
  };
}

/**
 * Cerca la quantità in tutti i testi forniti (formato, titolo, campi grezzi).
 * `price` serve solo per rilevare il caso ambiguo al taglio.
 */
export function parseQuantityDetailed(texts: (string | undefined | null)[], price = 0, productText = ""): QuantityResult {
  const joined = texts.filter(Boolean).join(" · ");
  const t = ` ${joined.toLowerCase().replace(/×/g, "x")} `;

  // Elettronica prima dei pesi: "lavatrice 8 kg" / "frigo 320 L" non devono
  // diventare €/kg o €/L.
  const electronics = parseElectronicsSpec(texts, price, productText);
  if (electronics) return electronics;

  // Prezzo unitario dichiarato nella fonte (OCR volantino):
  // "700 g al kg Euro 0,99" / "0,69 al kg ... 4 kg al pz Euro 2,76" / "al Kg € 1,13"
  const unitKgMatch =
    t.match(/al kg\s*(?:euro|€)?\s*([\d]+[.,][\d]{2})/) ??
    t.match(/€\s*\/\s*kg\s*([\d]+[.,][\d]{2})/) ??
    t.match(/([\d]+[.,][\d]{2})\s*al kg\b/);
  const unitKg = unitKgMatch ? num(unitKgMatch[1]) : null;

  // Multipack: 6x330ml, 3 x 200g, 2x1,5L, 4x125 g
  const multi = t.match(new RegExp(`(\\d+)\\s*x\\s*([\\d.,]+)\\s*${UNIT_RE}\\b`));
  if (multi) {
    const n = Number(multi[1]);
    const each = num(multi[2]);
    const base = toBase(n * each, multi[3]);
    const eachBase = toBase(each, multi[3]);
    const eachLabel = eachBase.unit === "l" ? `${fmtNum(eachBase.value)} L`
      : eachBase.unit === "kg" ? `${fmtNum(eachBase.value)} kg`
      : `${fmtNum(eachBase.value)} ${eachBase.unit}`;
    return {
      value: base.value, unit: base.unit,
      formatLabel: `${n} × ${eachLabel}`,
      confidence: "verified", ...ppu(price, base.value, base.unit),
    };
  }

  // Pesi/volumi espliciti (anche invertiti OCR: "g 700"), con limiti di sanità.
  const candidates: { value: number; unit: "g" | "kg" | "ml" | "l"; gramsOrMl: number }[] = [];
  for (const m of t.matchAll(new RegExp(`([\\d.,]+)\\s*${UNIT_RE}\\b`, "g"))) {
    const v = num(m[1]);
    if (!(v > 0)) continue;
    const base = toBase(v, m[2]);
    const gm = base.unit === "kg" || base.unit === "l" ? base.value * 1000 : base.value;
    if (gm < 10 || gm > 5000) continue; // "11 kg" biscotti = OCR sporco, scartato
    candidates.push({ ...base, gramsOrMl: gm });
  }
  for (const m of t.matchAll(/\b(g|gr|ml|kg)\s+([\d.,]+)\b/g)) {
    const v = num(m[2]);
    if (!(v > 0)) continue;
    const base = toBase(v, m[1]);
    const gm = base.unit === "kg" || base.unit === "l" ? base.value * 1000 : base.value;
    if (gm < 10 || gm > 5000) continue;
    candidates.push({ ...base, gramsOrMl: gm });
  }
  // Peso più frequente; a parità il più piccolo plausibile ("Kg1 ... 11 KG ... 1Kg" -> 1 kg).
  let explicit: typeof candidates[number] | null = null;
  if (candidates.length) {
    const freq = new Map<number, number>();
    for (const c of candidates) freq.set(c.gramsOrMl, (freq.get(c.gramsOrMl) ?? 0) + 1);
    explicit = [...candidates].sort((x, y) =>
      (freq.get(y.gramsOrMl)! - freq.get(x.gramsOrMl)!) || x.gramsOrMl - y.gramsOrMl)[0];
  }
  const labelOf = (value: number, unit: string) =>
    unit === "l" ? `${fmtNum(value)} L`
    : unit === "kg" ? `${fmtNum(value)} kg`
    : unit === "ml" && value >= 1000 ? `${fmtNum(value / 1000)} L`
    : unit === "g" && value >= 1000 ? `${fmtNum(value / 1000)} kg`
    : `${fmtNum(value)} ${unit}`;

  if (unitKg && price > 0) {
    if (Math.abs(price - unitKg) / unitKg < 0.02) {
      // Il prezzo È al kg (es. patate 0,69 al kg, rete da 4 kg a 2,76 al pz).
      return {
        value: explicit?.value ?? 1, unit: explicit?.unit ?? "kg",
        formatLabel: explicit ? `${labelOf(explicit.value, explicit.unit)} · al kg` : "al kg",
        confidence: "verified", pricePerUnit: round2(unitKg), pricePerUnitLabel: "€/kg",
      };
    }
    // Prezzo confezione + prezzo al kg: peso derivato per coerenza aritmetica.
    const derivedG = (price / unitKg) * 1000;
    if (derivedG >= 20 && derivedG <= 5000) {
      const useExplicit = explicit && Math.abs(explicit.gramsOrMl - derivedG) / derivedG < 0.2;
      const grams = useExplicit ? explicit!.gramsOrMl : Math.round(derivedG / 10) * 10;
      return {
        value: grams, unit: "g",
        formatLabel: grams >= 1000 ? `${fmtNum(grams / 1000)} kg` : `${grams} g`,
        confidence: "verified", pricePerUnit: round2(unitKg), pricePerUnitLabel: "€/kg",
      };
    }
  }

  if (explicit) {
    return {
      value: explicit.value, unit: explicit.unit,
      formatLabel: labelOf(explicit.value, explicit.unit),
      confidence: "verified", ...ppu(price, explicit.value, explicit.unit),
    };
  }

  // Vendita al peso dichiarata: "al kg", "prezzo al chilo", "€/kg"
  if (/(\bal kg\b|\bal chilo\b|€\s*\/\s*kg\b|euro al kg)/.test(t)) {
    return { value: 1, unit: "kg", formatLabel: "al kg", confidence: "verified", pricePerUnit: round2(price), pricePerUnitLabel: "€/kg" };
  }
  // All'etto dichiarato: "all'etto", "€/hg", "prezzo all'etto"
  if (/(all['’]etto|€\s*\/\s*hg|prezzo all['’]etto)/.test(t)) {
    return { value: 100, unit: "g", formatLabel: "all'etto (100 g)", confidence: "verified", pricePerUnit: round2(price * 10), pricePerUnitLabel: "€/kg" };
  }

  // Pezzi dichiarati: 12 pz, 4 rotoli, 6 uova (uova gestite come pezzi)
  const pieces = t.match(/(\d+)\s*(pz|pezzi|rotoli|panni|bustine|capsule|uova)\b/);
  if (pieces) {
    const n = Number(pieces[1]);
    const noun = pieces[2] === "pz" ? "pz" : pieces[2];
    return {
      value: n, unit: "pz", formatLabel: `${n} ${noun}`, confidence: "piece",
      pricePerUnit: round2(price / n), pricePerUnitLabel: "€/pz",
    };
  }

  // Nessun peso nella fonte. Formaggio/salume economico = quasi certo all'etto.
  const prod = productText.toLowerCase();
  if (price > 0 && price < 2.5 && BY_WEIGHT_HINTS.some((h) => prod.includes(h))) {
    return {
      value: 1, unit: "pz", formatLabel: "Peso non indicato", confidence: "ambiguous",
      pricePerUnit: round2(price), pricePerUnitLabel: "€/pz",
    };
  }

  return {
    value: 1, unit: "pz", formatLabel: "1 pz", confidence: "piece",
    pricePerUnit: round2(price), pricePerUnitLabel: "€/pz",
  };
}
