// Pipeline di normalizzazione a 3 livelli:
// Macrocategoria -> Categoria Atomica (~92 voci) -> Dettaglio Prodotto.
// Pura, testabile, senza I/O: stessa logica usata da scraper e API.
// Fallback: prodotto alimentare riconosciuto solo a livello macro ->
// atomic "Altro", NON scartato. Non alimentare -> null (mai inventato).
import type { MacroCategory, Offer, AtomicCategory } from "../../shared/types.js";
import { parseQuantityDetailed } from "./quantityParser.js";

export const ATOMIC_CATALOG: AtomicCategory[] = [
  { name: "Latte", macro: "Latticini", keywords: ["latte uht", "latte intero", "latte scremato", "latte parzialmente", "latte fresco", "latte"] },
  { name: "Ricotta", macro: "Latticini", keywords: ["ricotta"] },
  { name: "Mozzarella", macro: "Latticini", keywords: ["mozzarella", "ciliegine di mozzarella", "fior di latte", "bocconcini"] },
  { name: "Yogurt", macro: "Latticini", keywords: ["yogurt", "yoghurt", "kefir", "skyr"] },
  { name: "Burro", macro: "Latticini", keywords: ["burro"] },
  { name: "Parmigiano", macro: "Latticini", keywords: ["parmigiano", "grana padano", "grana"] },
  { name: "Formaggio", macro: "Latticini", keywords: ["formaggio", "pecorino", "gorgonzola", "taleggio", "fontina", "asiago", "provolone", "scamorza", "feta", "emmental", "edamer", "caciotta", "stracchino", "crescenza", "robiola", "mascarpone", "philadelphia", "sottilette", "formaggini"] },
  { name: "Panna", macro: "Latticini", keywords: ["panna da cucina", "panna fresca", "panna uht", "panna"] },
  { name: "Uova", macro: "Latticini", keywords: ["uova", "uovo"] },
  { name: "Bevanda vegetale", macro: "Latticini", keywords: ["bevanda di avena", "bevanda di soia", "bevanda di mandorla", "bevanda vegetale", "latte di soia", "latte di avena"] },
  { name: "Coca-Cola", macro: "Bibite", keywords: ["coca-cola", "coca cola"] },
  { name: "Fanta", macro: "Bibite", keywords: ["fanta", "aranciata"] },
  { name: "Acqua", macro: "Bibite", keywords: ["acqua minerale", "acqua naturale", "acqua frizzante", "acqua effervescente", "acqua"] },
  { name: "Succo", macro: "Bibite", keywords: ["succo di frutta", "succo", "nettare", "spremuta"] },
  { name: "Birra", macro: "Bibite", keywords: ["birra"] },
  { name: "Vino", macro: "Bibite", keywords: ["vino", "prosecco", "spumante", "champagne", "lambrusco", "chianti", "barbera", "pinot", "merlot", "sangiovese"] },
  { name: "Bibita gassata", macro: "Bibite", keywords: ["bibita", "gassosa", "chinotto", "sprite", "pepsi", "7up", "schweppes", "tonica", "cedrata", "cola"] },
  { name: "Tè freddo", macro: "Bibite", keywords: ["tè freddo", "the freddo", "ice tea", "estathe"] },
  { name: "Energy drink", macro: "Bibite", keywords: ["energy drink", "red bull", "monster energy"] },
  { name: "Pasta", macro: "Dispensa", keywords: ["spaghetti", "penne", "fusilli", "rigatoni", "mezze maniche", "farfalle", "tagliatelle", "linguine", "bucatini", "pasta"] },
  { name: "Olio EVO", macro: "Dispensa", keywords: ["olio extravergine", "olio evo", "olio di oliva", "olio extra vergine"] },
  { name: "Olio di semi", macro: "Dispensa", keywords: ["olio di semi", "olio di girasole", "olio di mais", "olio di arachidi"] },
  { name: "Riso", macro: "Dispensa", keywords: ["riso"] },
  { name: "Farina", macro: "Dispensa", keywords: ["farina"] },
  { name: "Passata", macro: "Dispensa", keywords: ["passata di pomodoro", "passata", "polpa di pomodoro", "pelati", "pomodori pelati"] },
  { name: "Caffè", macro: "Dispensa", keywords: ["caffè", "caffe", "capsule caffè", "cialde"] },
  { name: "Zucchero", macro: "Dispensa", keywords: ["zucchero"] },
  { name: "Tonno", macro: "Dispensa", keywords: ["tonno"] },
  { name: "Legumi", macro: "Dispensa", keywords: ["legumi", "fagioli", "ceci", "lenticchie", "piselli in scatola", "borlotti", "cannellini"] },
  { name: "Biscotti", macro: "Dispensa", keywords: ["biscotti", "frollini", "wafer", "taralli", "cracker", "grissini", "gallette"] },
  { name: "Pane", macro: "Dispensa", keywords: ["pane in cassetta", "pan bauletto", "pane", "fette biscottate", "piadina", "wrap", "tortilla"] },
  { name: "Cereali", macro: "Dispensa", keywords: ["cereali", "muesli", "corn flakes", "fiocchi d'avena", "granola"] },
  { name: "Marmellata e miele", macro: "Dispensa", keywords: ["marmellata", "confettura", "miele", "crema spalmabile", "nutella"] },
  { name: "Snack salati", macro: "Dispensa", keywords: ["patatine", "snack", "arachidi", "noci", "mandorle", "pistacchi", "frutta secca"] },
  { name: "Cioccolato", macro: "Dispensa", keywords: ["cioccolato", "cioccolatini", "praline", "uovo di pasqua", "panettone", "pandoro", "colomba"] },
  { name: "Salse e condimenti", macro: "Dispensa", keywords: ["maionese", "ketchup", "senape", "pesto", "sugo pronto", "salsa", "aceto", "dado", "brodo granulare"] },
  { name: "Sale e spezie", macro: "Dispensa", keywords: ["sale", "spezie", "pepe", "origano", "paprika"] },
  { name: "Conserve", macro: "Dispensa", keywords: ["conserva", "sottaceti", "olive", "capperi", "funghi sott'olio", "mais dolce", "sgombro", "sardine", "acciughe"] },
  { name: "Pollo", macro: "Carne e Pesce", keywords: ["petto di pollo", "cosce di pollo", "pollo", "tacchino", "fesa di tacchino"] },
  { name: "Manzo", macro: "Carne e Pesce", keywords: ["manzo", "bovino", "fettine", "macinato", "hamburger", "vitello", "scottona", "tagliata"] },
  { name: "Maiale", macro: "Carne e Pesce", keywords: ["maiale", "lonza", "arista", "costine", "salsiccia", "salsicce", "wurstel"] },
  { name: "Salmone", macro: "Carne e Pesce", keywords: ["salmone"] },
  { name: "Pesce", macro: "Carne e Pesce", keywords: ["orata", "branzino", "merluzzo", "nasello", "platessa", "pesce spada", "gamberi", "gamberetti", "calamari", "seppie", "cozze", "vongole", "filetti di pesce"] },
  { name: "Prosciutto", macro: "Carne e Pesce", keywords: ["prosciutto cotto", "prosciutto crudo", "prosciutto", "speck", "bresaola", "culatello"] },
  { name: "Salumi", macro: "Carne e Pesce", keywords: ["salame", "mortadella", "pancetta", "coppa", "soppressata", "finocchiona", "guanciale"] },
  { name: "Piatti pronti", macro: "Carne e Pesce", keywords: ["piatto pronto", "lasagne", "cannelloni", "ravioli", "tortellini", "gnocchi", "risotto pronto"] },
  { name: "Mele", macro: "Ortofrutta", keywords: ["mele", "mela"] },
  { name: "Banane", macro: "Ortofrutta", keywords: ["banane", "banana"] },
  { name: "Pomodori", macro: "Ortofrutta", keywords: ["pomodori ciliegino", "pomodorini", "pomodori", "pomodoro fresco", "ciliegino", "datterino"] },
  { name: "Patate", macro: "Ortofrutta", keywords: ["patate", "patata"] },
  { name: "Insalata", macro: "Ortofrutta", keywords: ["insalata", "lattuga", "rucola", "valeriana", "songino", "iceberg"] },
  { name: "Arance", macro: "Ortofrutta", keywords: ["arance", "arancia", "mandarini", "clementine", "limoni", "limone", "pompelmo"] },
  { name: "Frutta", macro: "Ortofrutta", keywords: ["fragole", "pere", "pesche", "albicocche", "ciliegie", "uva", "kiwi", "ananas", "melone", "anguria", "avocado", "mango"] },
  { name: "Verdura", macro: "Ortofrutta", keywords: ["zucchine", "melanzane", "peperoni", "carote", "cipolle", "aglio", "broccoli", "cavolfiore", "finocchi", "sedano", "funghi", "zucca", "spinaci", "bietole", "carciofi", "asparagi", "fagiolini"] },
  { name: "Pizza surgelata", macro: "Surgelati", keywords: ["pizza surgelata", "pizza"] },
  { name: "Gelato", macro: "Surgelati", keywords: ["gelato", "ghiaccioli", "sorbetto"] },
  { name: "Verdure surgelate", macro: "Surgelati", keywords: ["verdure surgelate", "piselli surgelati", "minestrone surgelato", "spinaci surgelati"] },
  { name: "Patate surgelate", macro: "Surgelati", keywords: ["patate fritte surgelate", "patatine surgelate", "crocchette"] },
  { name: "Pesce surgelato", macro: "Surgelati", keywords: ["bastoncini di pesce", "filetti surgelati", "gamberi surgelati"] },
  { name: "Surgelati pronti", macro: "Surgelati", keywords: ["surgelato", "surgelati", "sofficini", "cotoletta surgelata"] },
  { name: "Detersivo", macro: "Casa", keywords: ["detersivo lavatrice", "detersivo per lavatrice", "detersivo"] },
  { name: "Detersivo piatti", macro: "Casa", keywords: ["detersivo piatti", "detersivo lavastoviglie", "pastiglie lavastoviglie", "brillantante"] },
  { name: "Ammorbidente", macro: "Casa", keywords: ["ammorbidente"] },
  { name: "Carta igienica", macro: "Casa", keywords: ["carta igienica"] },
  { name: "Carta cucina", macro: "Casa", keywords: ["carta cucina", "scottex", "tovaglioli", "fazzoletti di carta"] },
  { name: "Pulizia casa", macro: "Casa", keywords: ["candeggina", "sgrassatore", "anticalcare", "detergente pavimenti", "vetril", "wc net", "disinfettante"] },
  { name: "Sacchetti e pellicole", macro: "Casa", keywords: ["sacchetti", "pellicola", "carta forno", "alluminio", "contenitori"] },
  { name: "Cibo animali", macro: "Casa", keywords: ["crocchette cane", "crocchette gatto", "cibo per cani", "cibo per gatti", "lettiera"] },
  { name: "Shampoo", macro: "Igiene", keywords: ["shampoo", "balsamo capelli"] },
  { name: "Dentifricio", macro: "Igiene", keywords: ["dentifricio", "spazzolino", "collutorio"] },
  { name: "Sapone", macro: "Igiene", keywords: ["sapone liquido", "sapone", "bagnoschiuma", "docciaschiuma"] },
  { name: "Cura persona", macro: "Igiene", keywords: ["deodorante", "crema corpo", "crema viso", "rasoio", "schiuma da barba", "assorbenti", "cotton fioc", "dischetti"] },
  { name: "Pannolini", macro: "Igiene", keywords: ["pannolini", "salviette neonato", "latte in polvere neonato", "omogeneizzato"] },  { name: "Dessert", macro: "Latticini", keywords: ["budino", "panna cotta", "tiramisù", "tiramisu", "creme caramel", "dessert"] },
  { name: "Aperitivo", macro: "Bibite", keywords: ["aperitivo", "spritz", "vermouth", "amaro", "liquore"] },
  { name: "Tè e tisane", macro: "Dispensa", keywords: ["tè in bustine", "camomilla", "tisana", "infuso"] },
  { name: "Cacao", macro: "Dispensa", keywords: ["cacao in polvere", "cacao", "cioccolata calda"] },
  { name: "Cous cous e cereali antichi", macro: "Dispensa", keywords: ["cous cous", "couscous", "quinoa", "farro", "orzo perlato", "bulgur", "polenta"] },
  { name: "Lievito", macro: "Dispensa", keywords: ["lievito di birra", "lievito", "bicarbonato"] },
  { name: "Pasta fresca", macro: "Dispensa", keywords: ["pasta fresca", "sfoglia fresca", "pasta sfoglia"] },
  { name: "Agnello", macro: "Carne e Pesce", keywords: ["agnello", "abbacchio"] },
  { name: "Coniglio", macro: "Carne e Pesce", keywords: ["coniglio"] },
  { name: "Erbe aromatiche", macro: "Ortofrutta", keywords: ["basilico fresco", "prezzemolo", "rosmarino fresco", "erbe aromatiche"] },
  { name: "Frutta surgelata", macro: "Surgelati", keywords: ["frutti di bosco surgelati", "frutta surgelata"] },
  { name: "Pile e lampadine", macro: "Casa", keywords: ["pile alcaline", "batterie aa", "lampadina led"] },
  { name: "Solare", macro: "Igiene", keywords: ["crema solare", "protezione solare", "doposole"] },
  { name: "Profumo e trucco", macro: "Igiene", keywords: ["profumo", "eau de toilette", "mascara", "rossetto", "fondotinta"] },
  { name: "Latte in polvere", macro: "Latticini", keywords: ["latte in polvere"] },
  { name: "Acqua tonica e soda", macro: "Bibite", keywords: ["acqua tonica", "soda", "ginger beer"] },
  { name: "Omogeneizzati", macro: "Igiene", keywords: ["omogeneizzato", "pappa neonato", "biscotti per neonati"] },
  { name: "Detergente intimo", macro: "Igiene", keywords: ["detergente intimo", "salviette intime"] },
  { name: "Mozzarella di bufala", macro: "Latticini", keywords: ["mozzarella di bufala", "bufala campana", "burrata"] },
  { name: "Olio aromatizzato", macro: "Dispensa", keywords: ["olio al tartufo", "olio piccante", "olio aromatizzato"] },
  // --- Elettronica (Fase 2): conflitti gestiti dalla priorità prodotto-testa
  // ("Carta forno" resta Casa, "Forno da incasso" è Elettronica;
  //  "Pastiglie lavastoviglie" resta Casa, "Lavastoviglie" è Elettronica).
  { name: "TV", macro: "Elettronica", keywords: ["smart tv", "televisore", "tv oled", "tv qled", "tv uhd", "tv 4k", "oled tv", "qled tv", "tv"] },
  { name: "Smartphone", macro: "Elettronica", keywords: ["smartphone", "iphone", "telefono cellulare", "cellulare"] },
  { name: "Notebook", macro: "Elettronica", keywords: ["notebook", "laptop", "macbook", "chromebook", "computer portatile"] },
  { name: "Tablet", macro: "Elettronica", keywords: ["tablet", "ipad"] },
  { name: "Frigorifero", macro: "Elettronica", keywords: ["frigorifero combinato", "frigorifero side by side", "frigorifero", "frigo combinato", "congelatore", "freezer"] },
  { name: "Lavatrice", macro: "Elettronica", keywords: ["lavatrice", "lavasciuga"] },
  { name: "Asciugatrice", macro: "Elettronica", keywords: ["asciugatrice"] },
  { name: "Forno", macro: "Elettronica", keywords: ["forno da incasso", "forno elettrico", "forno ventilato", "forno a microonde", "forno"] },
  { name: "Microonde", macro: "Elettronica", keywords: ["microonde"] },
  { name: "Piano cottura", macro: "Elettronica", keywords: ["piano cottura", "piano a induzione", "piano induzione", "piano a gas", "cucina a gas", "cucina elettrica"] },
  { name: "Lavastoviglie", macro: "Elettronica", keywords: ["lavastoviglie da incasso", "lavastoviglie"] },
  { name: "Aspirapolvere", macro: "Elettronica", keywords: ["robot aspirapolvere", "aspirapolvere", "scopa elettrica"] },
  { name: "Cuffie", macro: "Elettronica", keywords: ["cuffie", "auricolari", "earbuds", "airpods"] },
  { name: "Console", macro: "Elettronica", keywords: ["console giochi", "console", "playstation", "ps5", "xbox", "nintendo switch"] },
  { name: "Stampante", macro: "Elettronica", keywords: ["stampante", "multifunzione inkjet", "stampante laser"] },
  { name: "Climatizzatore", macro: "Elettronica", keywords: ["climatizzatore", "condizionatore", "climatizzatore split"] },
  { name: "Monitor", macro: "Elettronica", keywords: ["monitor gaming", "monitor"] },
  { name: "Smartwatch", macro: "Elettronica", keywords: ["smartwatch", "smart watch", "apple watch"] },
  { name: "Fotocamera", macro: "Elettronica", keywords: ["fotocamera", "mirrorless", "reflex", "action cam", "videocamera"] },
  { name: "Audio", macro: "Elettronica", keywords: ["soundbar", "altoparlante bluetooth", "cassa bluetooth", "home theatre", "home theater"] },
  { name: "Piccoli elettrodomestici", macro: "Elettronica", keywords: ["friggitrice ad aria", "friggitrice", "macchina da caffè", "macchina caffè", "macchina per caffè", "tostapane", "frullatore", "impastatrice", "robot da cucina", "spremiagrumi", "bollitore elettrico", "ferro da stiro", "asciugacapelli", "phon", "rasoio elettrico", "spazzolino elettrico", "deumidificatore", "ventilatore", "stufa elettrica", "termoventilatore", "piastra per capelli", "epilatore", "tagliacapelli", "regolabarba", "piccoli elettrodomestici"] },
  { name: "Informatica e accessori", macro: "Elettronica", keywords: ["tastiera", "mouse wireless", "ssd", "hard disk", "router", "powerbank", "caricabatterie", "webcam", "drone", "ebook reader", "kindle", "speaker bluetooth"] },
];

// Indizi a livello macrocategoria per il fallback "Altro".
const MACRO_HINTS: { macro: MacroCategory; keywords: string[] }[] = [
  { macro: "Latticini", keywords: ["formaggio", "latticini", "caseificio"] },
  { macro: "Bibite", keywords: ["bevanda", "bibita", "drink"] },
  { macro: "Dispensa", keywords: ["conserve", "snack", "dolci", "dispensa", "alimentari"] },
  { macro: "Carne e Pesce", keywords: ["carne", "pesce", "salumi", "gastronomia", "macelleria", "pescheria"] },
  { macro: "Ortofrutta", keywords: ["frutta", "verdura", "ortaggi", "ortofrutta"] },
  { macro: "Surgelati", keywords: ["surgelato", "surgelati", "congelato"] },
  { macro: "Casa", keywords: ["pulizia", "detergenza", "casalinghi"] },
  { macro: "Igiene", keywords: ["igiene", "cura persona", "cosmetica"] },
  { macro: "Elettronica", keywords: ["elettronica", "elettrodomestici", "elettrodomestico", "informatica", "telefonia", "grandi elettrodomestici"] },
];

const norm = (s: string) =>
  " " + s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";

function kwPos(text: string, kw: string): number {
  // Confini di parola: "latte" non deve colpire "cioccolato", "cola" non "scolapasta".
  return text.indexOf(" " + norm(kw).trim() + " ");
}
function kwHit(text: string, kw: string): boolean { return kwPos(text, kw) >= 0; }

export function categorize(text: string): { atomic: string; macro: MacroCategory } | null {
  const t = norm(text);
  let best: AtomicCategory | null = null;
  let bestScore = 0;
  for (const a of ATOMIC_CATALOG) {
    for (const kw of a.keywords) {
      const pos = kwPos(t, kw);
      if (pos < 0) continue;
      // Il prodotto-testa a inizio titolo vince sugli ingredienti citati dopo
      // ("Tonno all'olio di oliva" = Tonno, non Olio EVO).
      const score = kw.length + (pos <= 1 ? 14 : pos < 12 ? 4 : 0);
      if (score > bestScore) { best = a; bestScore = score; }
    }
  }
  return best ? { atomic: best.name, macro: best.macro } : null;
}

/** Come categorize, ma con fallback macrocategoria -> atomic "Altro". */
export function categorizeWithFallback(text: string): { atomic: string; macro: MacroCategory } | null {
  const exact = categorize(text);
  if (exact) return exact;
  const t = norm(text);
  for (const h of MACRO_HINTS) {
    if (h.keywords.some((kw) => kwHit(t, kw))) return { atomic: "Altro", macro: h.macro };
  }
  return null;
}

/** Compatibilità: "500 g" | "1 L" | "6x330 ml" -> {value, unit}. */
export function parseQuantity(format: string): { value: number; unit: "g" | "kg" | "ml" | "l" | "pz" } {
  const r = parseQuantityDetailed([format], 0, format);
  return { value: r.value, unit: r.unit };
}

/** Prezzo normalizzato: €/kg solidi, €/L liquidi, €/pz altrimenti. */
export function pricePerUnit(price: number, format: string): { value: number; label: string } {
  const r = parseQuantityDetailed([format], price, format);
  return { value: r.pricePerUnit, label: r.pricePerUnitLabel };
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

const isVerified = (o: Offer) =>
  o.unitConfidence ? o.unitConfidence === "verified" : o.pricePerUnitLabel === "€/kg" || o.pricePerUnitLabel === "€/L";

/** Ordinamento onesto "più conveniente": prima €/kg e €/L verificati,
 *  poi offerte al pezzo/peso non indicato (mai mescolate). */
export function sortOffers(offers: Offer[], sort: "best" | "nearest" | "expiring" | "discount"): Offer[] {
  const list = [...offers];
  if (sort === "nearest") return list.sort((a, b) => (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999) || a.price - b.price);
  if (sort === "expiring") return list.sort((a, b) => (a.validTo || "9999").localeCompare(b.validTo || "9999") || a.price - b.price);
  if (sort === "discount") return list.sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0) || a.price - b.price);
  return list.sort((a, b) => {
    const va = isVerified(a), vb = isVerified(b);
    if (va !== vb) return va ? -1 : 1;
    if (va && vb) return a.pricePerUnit - b.pricePerUnit || (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999);
    return a.price - b.price || (a.store.distanceKm ?? 999) - (b.store.distanceKm ?? 999);
  });
}

/** Migliore offerta secondo l'ordinamento onesto sopra. */
export function bestOffer(offers: Offer[]): Offer | null {
  if (!offers.length) return null;
  return sortOffers(offers, "best")[0];
}
