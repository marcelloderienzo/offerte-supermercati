// Formattazione e pulizia per la UI consumer.
// Applicata anche ai dati vecchi (embedded/Pages v1.0.2): niente doppio €,
// niente marca/catena duplicate, date umane italiane, distanze con ~.
import type { ApiOffer } from "./api";

const ACRONYMS = new Set(["UHT", "DOP", "IGP", "DOC", "DOCG", "EVO", "BIO", "AOP", "STG", "IGT", "XL", "XXL"]);
const SMALL = new Set(["di", "da", "a", "in", "con", "su", "per", "tra", "fra", "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "e", "o", "al", "allo", "alla", "ai", "agli", "alle", "del", "dello", "della", "dei", "degli", "delle", "nel", "nella", "sul", "sulla"]);
const PROPER = new Set(["padano", "parmigiano", "reggiano", "roma", "italia", "campana", "sicilia", "toscana", "piemonte", "paradiso", "malga"]);

function capWord(w: string, first: boolean): string {
  if (!w) return w;
  const lower = w.toLowerCase();
  if (lower === "coca-cola") return "Coca-Cola";
  if (ACRONYMS.has(w.toUpperCase()) && /^[A-Za-z]{2,5}$/.test(w)) return w.toUpperCase();
  if (/^\d/.test(w)) return w;
  if (!first && SMALL.has(lower)) return lower;
  if (!first && PROPER.has(lower)) return lower.charAt(0).toUpperCase() + lower.slice(1);
  if (!first) return lower.replace(/’/g, "'");
  if (lower.includes("'") || lower.includes("’")) {
    const parts = lower.split(/(['’])/);
    return parts.map((p, i) => (p === "'" || p === "’" ? "'" : i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join("");
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function italianTitle(raw: string): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.split(" ").map((w, i) => capWord(w, i === 0)).join(" ");
}

export function cleanBrand(brand = ""): string {
  const b = String(brand ?? "").replace(/\s+/g, " ").trim();
  if (!b) return "";
  return b.split(" ").map((w) => {
    const lower = w.toLowerCase();
    if (ACRONYMS.has(w.toUpperCase()) && /^[A-Za-z]{2,5}$/.test(w)) return w.toUpperCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function displayTitle(o: Pick<ApiOffer, "product" | "brand" | "displayTitle">): string {
  if (o.displayTitle) return o.displayTitle;
  let t = String(o.product ?? "").replace(/\s+/g, " ").trim();
  const b = String(o.brand ?? "").trim();
  if (b) {
    const re = new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-–—:]?\\s+`, "i");
    if (re.test(t)) t = t.replace(re, "").trim();
    else if (norm(t).startsWith(norm(b) + " ")) {
      t = t.split(/\s+/).slice(b.split(/\s+/).length).join(" ").replace(/^[-–—:]\s*/, "").trim();
    }
  }
  return italianTitle(t.replace(/^[-–—:]\s*/, "").trim() || o.product);
}

export function cleanAddress(chain: string, address = "", city = ""): string {
  let a = String(address ?? "").replace(/\s+/g, " ").trim();
  const c = String(chain ?? "").trim();
  if (c) {
    const re = new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-–—:]?\\s*`, "i");
    while (re.test(a)) a = a.replace(re, "").trim();
  }
  if (city) a = a.replace(new RegExp(`,\\s*${city}\\s*$`, "i"), "").trim();
  return a;
}

/** "Conad · Via Roma 10" — catena + indirizzo reale, senza duplicazioni. */
export function storeLabel(o: ApiOffer): string {
  const a = cleanAddress(o.store.chain, o.store.address, o.store.city);
  if (!a || norm(a) === norm(o.store.chain)) return o.store.chain;
  return `${o.store.chain} · ${a}`;
}

export const eur = (n: number) => `€ ${n.toFixed(2).replace(".", ",")}`;
/** Pillola normalizzata pulita: "3,45 €/L" — mai "€ 0,69 €/pz". */
export const ppuLabel = (o: ApiOffer) =>
  `${o.pricePerUnit.toFixed(2).replace(".", ",")} ${o.pricePerUnitLabel}`;

/**
 * "1,4 km" se la distanza è da un negozio reale (estimated === false),
 * "~1,4 km" se stimata o sconosciuta (dati vecchi senza il campo).
 */
export const distLabel = (km?: number, estimated?: boolean) =>
  km === undefined || km === null || !Number.isFinite(km)
    ? ""
    : `${estimated === false ? "" : "~"}${km.toFixed(1).replace(".", ",")} km`;

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
export function humanDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function daysLeft(validTo: string): number {
  const end = new Date(validTo);
  if (isNaN(end.getTime())) return 999;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - today.getTime()) / 86400000);
}
/** "Scade oggi" | "Scade domani" | "Scade tra 2 gg" | "Fino al 27 dic" — mai ISO. */
export function expiryLabel(validTo: string): string {
  if (!validTo) return "";
  const d = daysLeft(validTo);
  if (d < 0) return "Scaduta";
  if (d === 0) return "Scade oggi";
  if (d === 1) return "Scade domani";
  if (d <= 7) return `Scade tra ${d} gg`;
  return `Fino al ${humanDate(validTo)}`;
}
export const shortDateHuman = (iso: string) => humanDate(iso) || iso;
export function updatedLabel(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return `oggi alle ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`;
  }
  return humanDate(iso);
}

// --- Quantità lato client (specchio del backend, per dati vecchi) ---
const BY_WEIGHT = ["grana", "parmigiano", "prosciutto", "salame", "mortadella", "speck", "bresaola", "pancetta", "coppa", "formaggio", "pecorino", "gorgonzola", "taleggio", "fontina", "provolone", "scamorza", "feta", "porchetta", "lonza"];
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Normalizza un'offerta di qualsiasi versione: testi puliti + quantità onesta. */
export function normalizeOffer(o: ApiOffer): ApiOffer {
  const brand = cleanBrand(o.brand);
  const title = displayTitle({ ...o, brand });
  let { format, pricePerUnit, pricePerUnitLabel, unitConfidence } = o;
  const text = ` ${o.product.toLowerCase()} ${format.toLowerCase()} `;
  const hasWeight = /(\d+\s*x\s*[\d.,]+\s*(kg|gr|g|ml|cl|l)\b|[\d.,]+\s*(kg|gr|g|ml|cl|lt|l)\b|al kg|all['’]etto|€\s*\/\s*(kg|hg))/.test(text);
  if (!unitConfidence) {
    if (hasWeight && (pricePerUnitLabel === "€/kg" || pricePerUnitLabel === "€/L")) {
      unitConfidence = "verified";
    } else if (!hasWeight && o.price < 2.5 && BY_WEIGHT.some((h) => o.product.toLowerCase().includes(h))) {
      unitConfidence = "ambiguous";
      format = "Peso non indicato";
      pricePerUnit = round2(o.price);
      pricePerUnitLabel = "€/pz";
    } else {
      unitConfidence = pricePerUnitLabel === "€/kg" || pricePerUnitLabel === "€/L" ? "verified" : "piece";
    }
  }
  if (format === "1 pz" && unitConfidence === "ambiguous") format = "Peso non indicato";
  return {
    ...o, brand, displayTitle: title, format, pricePerUnit, pricePerUnitLabel, unitConfidence,
    store: {
      ...o.store,
      // Nome reale del negozio se presente (OSM), altrimenti la catena.
      name: o.store.name?.trim() ? o.store.name : o.store.chain,
      address: cleanAddress(o.store.chain, o.store.address, o.store.city),
    },
  };
}

export const isVerified = (o: ApiOffer) =>
  o.unitConfidence ? o.unitConfidence === "verified" : o.pricePerUnitLabel === "€/kg" || o.pricePerUnitLabel === "€/L";
