import { useCallback, useEffect, useRef, useState } from "react";
import { api, shortDate, shortTime, type ApiOffer, type DatasetInfo, type Suggest } from "./lib/api";
import LocationBar from "./components/LocationBar";
import SearchResults from "./components/SearchResults";
import OfferDetail from "./components/OfferDetail";
import ShoppingList, { type ListItem } from "./components/ShoppingList";

const MACRO = [
  { name: "Latticini", emoji: "🧀" }, { name: "Bibite", emoji: "🥤" },
  { name: "Dispensa", emoji: "🍝" }, { name: "Carne e Pesce", emoji: "🥩" },
  { name: "Ortofrutta", emoji: "🥦" }, { name: "Surgelati", emoji: "🍦" },
  { name: "Casa", emoji: "🏠" }, { name: "Igiene", emoji: "🧴" },
] as const;

const ROMA = { lat: 41.9028, lng: 12.4964, label: "Roma, 00100" };

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}

/** UN SOLO messaggio di stato in tutta l'app: mai due testi che si
 *  contraddicono ("refresh a 0" + "nessun backend" insieme). */
type Status = { text: string; tone: "ok" | "info" | "warn" };

function originLabel(d: DatasetInfo): string {
  if (d.origin === "backend") return "dal backend";
  if (d.origin === "hosted-json") return "dal file pubblico";
  if (d.origin === "cache") return "salvati sul telefono";
  return "offline";
}

function datasetLine(d: DatasetInfo): string {
  return `Dati PromoQui del ${shortDate(d.refreshedAt)} · ${d.offers.length} offerte · ${originLabel(d)}`;
}

export default function App() {
  const [loc, setLoc] = useState(ROMA);
  const [radius, setRadius] = useState(5);
  const [q, setQ] = useState("");
  const [suggests, setSuggests] = useState<Suggest[]>([]);
  const [results, setResults] = useState<ApiOffer[] | null>(null);
  const [sort, setSort] = useState<"best" | "nearest" | "expiring">("best");
  const [selected, setSelected] = useState<ApiOffer | null>(null);
  const [tab, setTab] = useState<"home" | "list">("home");
  const [theme, setTheme] = useState<"light" | "dark" | "auto">("auto");
  const [recent, setRecent] = useState<string[]>(() => load("recent-searches", []));
  const [list, setList] = useState<ListItem[]>(() => load("shopping-list", []));
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  // All'avvio: UNA sola riga che dice da dove vengono i dati e di quando sono.
  useEffect(() => {
    api.dataset()
      .then((d) => setStatus({ text: datasetLine(d), tone: d.origin === "embedded" ? "info" : "ok" }))
      .catch(() => setStatus({ text: "Dati non disponibili.", tone: "warn" }));
  }, []);

  const doRefresh = async () => {
    setRefreshing(true);
    setStatus({ text: "Aggiornamento in corso…", tone: "info" });
    try {
      const r = await api.refresh({ city: "Roma", lat: loc.lat, lng: loc.lng });
      if (r.ok) {
        // UN solo messaggio di successo. Le catene fallite, se ci sono,
        // stanno nella STESSA riga — non in un secondo paragrafo.
        const failed = r.failed.length > 0 ? ` · non aggiornate: ${r.failed.join(", ")}` : "";
        setStatus({
          text: `Aggiornato ${shortTime(r.refreshedAt)} — ${r.fetched} offerte da ${r.source === "promoqui" ? "PromoQui" : r.source}${failed}`,
          tone: "ok",
        });
        search(q, sort);
      } else {
        // UN solo messaggio onesto (api.refresh lo costruisce già così).
        setStatus({ text: r.note, tone: "warn" });
      }
    } catch {
      setStatus({ text: "Aggiornamento non riuscito — riprova più tardi, i dati salvati restano validi.", tone: "warn" });
    } finally {
      setRefreshing(false);
    }
  };
  const debounce = useRef<number | undefined>(undefined);

  useEffect(() => { localStorage.setItem("recent-searches", JSON.stringify(recent)); }, [recent]);
  useEffect(() => { localStorage.setItem("shopping-list", JSON.stringify(list)); }, [list]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme === "auto" ? "" : theme;
    if (theme === "auto") delete document.documentElement.dataset.theme;
  }, [theme]);

  const search = useCallback(async (query: string, s = sort, macro?: string) => {
    const params: Record<string, string | number> = { lat: loc.lat, lng: loc.lng, radius_km: radius, sort: s };
    if (query) params.q = query;
    if (macro) params.macro = macro;
    try {
      const r = await api.offers(params);
      setResults(r.offers);
      if (query && !recent.includes(query)) setRecent((prev) => [query, ...prev].slice(0, 6));
    } catch {
      setStatus({ text: "Mostro i dati salvati sul telefono.", tone: "info" });
    }
  }, [loc, radius, sort, recent]);

  const onQuery = (v: string) => {
    setQ(v);
    window.clearTimeout(debounce.current);
    if (v.trim().length < 2) { setSuggests([]); return; }
    debounce.current = window.setTimeout(async () => {
      try { setSuggests((await api.suggest(v.trim())).suggestions); } catch { /* offline: nessun suggerimento */ }
    }, 120); // completamento quasi istantaneo
  };

  const submit = (query = q) => { setSuggests([]); search(query.trim()); };

  const gps = async () => {
    // 1) Geolocalizzazione nativa Capacitor (nell'APK Android)
    try {
      const { Geolocation } = await import("@capacitor/geolocation");
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Posizione GPS" });
      return;
    } catch { /* non in ambiente Capacitor: fallback browser */ }
    // 2) Fallback browser (PWA web)
    navigator.geolocation?.getCurrentPosition(
      (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: "Posizione GPS" }),
      () => setStatus({ text: "GPS non disponibile o negato: inserisci città o CAP manualmente.", tone: "warn" }),
    );
  };

  const addToList = (o: ApiOffer) =>
    setList((prev) => {
      const ex = prev.find((i) => i.offer.id === o.id);
      return ex ? prev.map((i) => i.offer.id === o.id ? { ...i, qty: i.qty + 1 } : i)
        : [...prev, { offer: o, qty: 1, addedAt: new Date().toISOString() }];
    });

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">Offerte<span>·Roma</span></div>
        <button className="icon-btn" aria-label="Cambia tema" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? "☀️" : "🌙"}
        </button>
      </header>

      {status && <p className={`status-line tone-${status.tone}`}>{status.text}</p>}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "4px 0 12px" }}>
        <button className="btn btn-primary" onClick={doRefresh} disabled={refreshing}>
          {refreshing ? "Aggiornamento…" : "🔄 Aggiorna offerte"}
        </button>
      </div>

      <LocationBar
        label={loc.label}
        radiusKm={radius}
        onRadius={(r) => { setRadius(r); if (results) search(q, sort); }}
        onGps={gps}
        onManual={(city, cap) => setLoc({ ...ROMA, label: `${city}${cap ? ", " + cap : ""}` })}
      />

      {tab === "home" ? (
        <>
          <section className="hero-search">
            <h1>Cosa ti serve oggi?</h1>
            <div className="search-box">
              <span aria-hidden>🔍</span>
              <input
                value={q} onChange={(e) => onQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="Latte, Ricotta, Pasta…"
                aria-label="Cosa ti serve oggi?"
              />
              <button onClick={() => submit()}>Cerca</button>
            </div>
            {!!suggests.length && (
              <div className="suggest">
                {suggests.map((s) => (
                  <button key={s.atomic} onClick={() => { setQ(s.atomic); submit(s.atomic); }}>
                    <span><b>{s.atomic}</b> · {s.macro}</span><span>{s.count} offerte</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {!!recent.length && !results && (
            <>
              <div className="section-title">Ricerche recenti</div>
              <div className="sort-row">
                {recent.map((r) => <button key={r} className="chip" onClick={() => { setQ(r); submit(r); }}>{r}</button>)}
              </div>
            </>
          )}

          {results ? (
            <>
              <button className="btn btn-ghost" onClick={() => { setResults(null); setQ(""); }}>← Torna alla home</button>
              <SearchResults offers={results} sort={sort} onSort={(s) => { setSort(s); search(q, s); }} onSelect={setSelected} />
            </>
          ) : (
            <>
              <div className="section-title">Categorie</div>
              <div className="bento">
                {MACRO.map((m) => (
                  <button key={m.name} className="macro-card" onClick={() => search("", sort, m.name)}>
                    <span className="emoji">{m.emoji}</span>
                    <span className="name">{m.name}</span>
                    <span className="sub">Sfoglia le offerte</span>
                  </button>
                ))}
              </div>
              <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 16 }}>
                Le categorie atomiche (Latte, Ricotta, Coca-Cola…) non intasano la home:
                alimentano la ricerca con completamento automatico.
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <h1 style={{ fontSize: 22 }}>Lista della spesa</h1>
          <ShoppingList items={list} onRemove={(id) => setList((p) => p.filter((i) => i.offer.id !== id))} onClear={() => setList([])} />
        </>
      )}

      {selected && <OfferDetail offer={selected} onClose={() => setSelected(null)} onAdd={addToList} />}

      <nav className="tabbar">
        <button className={tab === "home" ? "active" : ""} onClick={() => setTab("home")}>🏠 Home</button>
        <button className={tab === "list" ? "active" : ""} onClick={() => setTab("list")}>🧺 Lista ({list.reduce((s, i) => s + i.qty, 0)})</button>
      </nav>
    </div>
  );
}
