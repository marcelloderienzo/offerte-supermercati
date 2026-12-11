// Pulizia testi per la UI consumer: niente marca/catena duplicate,
// niente Title Case inglese, acronimi preservati. Puro e testabile.

const ACRONYMS = new Set([
  "UHT", "DOP", "IGP", "DOC", "DOCG", "EVO", "BIO", "AOP", "STG", "IGT",
  "XL", "XXL", "SRL", "SPA",
]);
const SMALL = new Set([
  "di", "da", "a", "in", "con", "su", "per", "tra", "fra", "il", "lo",
  "la", "i", "gli", "le", "un", "uno", "una", "e", "o", "al", "allo",
  "alla", "ai", "agli", "alle", "del", "dello", "della", "dei", "degli",
  "delle", "nel", "nella", "sul", "sulla",
]);
const PROPER = new Set(["padano","parmigiano","reggiano","roma","italia","campana","sicilia","toscana","piemonte","barilla","granarolo","milbona","paradiso","malga"]);
const SPECIAL: Record<string, string> = {
  "coca-cola": "Coca-Cola",
  "coca": "Coca",
  "cola": "Cola",
};

function capWord(w: string, first: boolean): string {
  if (!w) return w;
  const lower = w.toLowerCase();
  if (SPECIAL[lower]) return SPECIAL[lower];
  if (ACRONYMS.has(w.toUpperCase()) && /^[A-Za-z]{2,5}$/.test(w)) return w.toUpperCase();
  // Unità/misure attaccate a numeri: 500g, 1l, 6x330ml restano com'erano (l -> L)
  if (/^\d/.test(w)) return w.replace(/(\d)l$/i, "$1 L").replace(/(\d)kg$/i, "$1 kg");
  if (!first && SMALL.has(lower)) return lower;
  if (!first && PROPER.has(lower)) return lower.charAt(0).toUpperCase() + lower.slice(1);
  if (!first) {
    if (lower.includes("'") || lower.includes("\u2019")) return lower.replace(/\u2019/g, "'");
    if (lower.includes("-")) return lower.split("-").map((x) => capWord(x, false)).join("-");
    return lower;
  }
  // Parole con apostrofo: all'olio, d'oliva, l'etto
  if (lower.includes("'") || lower.includes("’")) {
    const parts = lower.split(/(['’])/);
    return parts.map((p, i) => {
      if (p === "'" || p === "’") return "'";
      if (i === 0) return first ? p.charAt(0).toUpperCase() + p.slice(1) : p;
      return p;
    }).join("");
  }
  if (lower.includes("-")) {
    return lower.split("-").map((p, i) => capWord(p, first && i === 0)).join("-");
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** "Panna Da Cucina UHT" -> "Panna da cucina UHT"; "CILIEGINE DI MOZZARELLA" -> "Ciliegine di mozzarella". */
export function italianTitle(raw: string): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.split(" ").map((w, i) => capWord(w, i === 0)).join(" ");
}

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Rimuove la marca ripetuta all'inizio del titolo: "Malga Paradiso - Panna…" + brand "Malga Paradiso" -> "Panna…". */
export function displayTitle(product: string, brand = ""): string {
  let t = String(product ?? "").replace(/\s+/g, " ").trim();
  const b = String(brand ?? "").trim();
  if (b) {
    const re = new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-–—:]?\\s+`, "i");
    if (re.test(t)) t = t.replace(re, "").trim();
    else if (norm(t).startsWith(norm(b) + " ")) {
      // Marca senza separatore: taglia le prime N parole della marca.
      const n = b.split(/\s+/).length;
      t = t.split(/\s+/).slice(n).join(" ").replace(/^[-–—:]\s*/, "").trim();
    }
  }
  // Separatore residuo tipo "Pam - Classica…" quando brand = catena: già gestito sopra.
  t = t.replace(/^[-–—:]\s*/, "").trim();
  return italianTitle(t || product);
}

export function cleanBrand(brand = ""): string {
  const b = String(brand ?? "").replace(/\s+/g, " ").trim();
  if (!b) return "";
  return b.split(" ").map((w) => {
    const lower = w.toLowerCase();
    if (ACRONYMS.has(w.toUpperCase()) && /^[A-Za-z]{2,5}$/.test(w)) return w.toUpperCase();
    if (SPECIAL[lower]) return SPECIAL[lower];
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}

/** "MD — Via Licata, Roma" (chain MD, address "Via Licata, Roma") -> address pulito senza catena/città ripetute. */
export function cleanAddress(chain: string, address = "", city = ""): string {
  let a = String(address ?? "").replace(/\s+/g, " ").trim();
  const c = String(chain ?? "").trim();
  if (c) {
    const re = new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-–—:]?\\s*`, "i");
    while (re.test(a)) a = a.replace(re, "").trim();
  }
  if (city) {
    const reCity = new RegExp(`,\\s*${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    a = a.replace(reCity, "").trim();
  }
  return a;
}

/** Etichetta negozio per UI: "MD · Via Licata" oppure solo "Eurospin". */
export function storeLabel(chain: string, address = "", city = ""): string {
  const a = cleanAddress(chain, address, city);
  return a ? `${chain} · ${a}` : chain;
}
