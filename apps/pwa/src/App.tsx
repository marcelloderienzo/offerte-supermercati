import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, SlidersHorizontal, Search, X, ArrowLeft, Home, ShoppingBasket } from "lucide-react";
import { api, type ApiOffer, type DatasetInfo, type Suggest } from "./lib/api";
import { updatedLabel, humanDate, normalizeOffer } from "./lib/format";
import { nearestDistanceKm } from "./lib/embedded";
import LocationBar from "./components/LocationBar";
import SearchResults, { type Sort } from "./components/SearchResults";
import OfferDetail from "./components/OfferDetail";
import ShoppingList, { type ListItem } from "./components/ShoppingList";
import SettingsSheet, { type Theme } from "./components/SettingsSheet";

const MACRO = [
  { name: "Latticini", emoji: "🧀" }, { name: "Bibite", emoji: "🥤" },
  { name: "Dispensa", emoji: "🍝" }, { name: "Carne e Pesce", emoji: "🥩" },
  { name: "Ortofrutta", emoji: "🥦" }, { name: "Surgelati", emoji: "🍦" },
  { name: "Casa", emoji: "🏠" }, { name: "Igiene", emoji: "🧴" },
  { name: "Elettronica", emoji: "📺" },
] as const;
const FREQUENT = ["Latte", "Olio EVO", "Pasta", "Caffè"];
const ROMA = { lat: 41.9028, lng: 12.4964, label: "Roma, 00100" };

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}

type View = { kind: "home" } | { kind: "results"; query: string; macro?: string };

export default function App() {
  const [loc, setLoc] = useState(ROMA);
  const [radius, setRadius] = useState(5);
  const [q, setQ] = useState("");
  const [suggests, setSuggests] = useState<Suggest[]>([]);
  const [results, setResults] = useState<ApiOffer[] | null>(null);
  const [view, setView] = useState<View>({ kind: "home" });
  const [sort, setSort] = useState<Sort>("best");
  const [selected, setSelected] = useState<ApiOffer | null>(null);
  const [tab, setTab] = useState<"home" | "list">("home");
  const [theme, setTheme] = useState<Theme>(() => load<Theme>("theme", "system"));
  const [recent, setRecent] = useState<string[]>(() => load("recent-searches", []));
  const [list, setList] = useState<ListItem[]>(() =>
    load<ListItem[]>("shopping-list", []).map((i) => ({ ...i, offer: normalizeOffer(i.offer) })));
  const [refreshing, setRefreshing] = useState(false);
  const [dataset, setDataset] = useState<DatasetInfo | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const debounce = useRef<number | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3500);
  }, []);

  useEffect(() => { localStorage.setItem("recent-searches", JSON.stringify(recent)); }, [recent]);
  useEffect(() => { localStorage.setItem("shopping-list", JSON.stringify(list)); }, [list]);
  useEffect(() => {
    localStorage.setItem("theme", JSON.stringify(theme));
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  const search = useCallback(async (query: string, s: Sort = sort, macro?: string) => {
    const params: Record<string, string | number> = { lat: loc.lat, lng: loc.lng, radius_km: radius, sort: s };
    if (query) params.q = query;
    if (macro) params.macro = macro;
    try {
      let r = await api.offers(params);
      if (r.offers.length === 0 && radius < 10) {
        const wider = await api.offers({ ...params, radius_km: 10 });
        if (wider.offers.length > 0) {
          r = wider;
          setRadius(10);
          showToast(`Nessuna entro ${radius} km: mostro entro 10 km.`);
        }
      }
      setResults(r.offers);
      setView({ kind: "results", query, macro });
    } catch {
      setBanner("Impossibile caricare le offerte ora. Mostro quelle salvate.");
    }
  }, [loc, radius, sort, showToast]);

  // Avvio: dataset locale subito, poi controllo silenzioso se >6h.
  useEffect(() => {
    let alive = true;
    api.dataset().then(async (d) => {
      if (!alive) return;
      setDataset(d);
      const updated = await api.maybeAutoRefresh();
      if (updated && alive) {
        const fresh = await api.dataset();
        setDataset(fresh);
        showToast(`Offerte aggiornate: ${fresh.offers.length} offerte.`);
      }
    }).catch(() => setBanner("Offerte non disponibili ora."));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const r = await api.refresh({ city: "Roma", lat: loc.lat, lng: loc.lng });
      const d = await api.dataset();
      setDataset(d);
      if (r.ok) {
        setBanner(null);
        showToast(`Aggiornato ${updatedLabel(r.refreshedAt)} · ${r.fetched} offerte.`);
        if (view.kind === "results") void search(view.query, sort, view.macro);
      } else {
        setBanner(r.note);
      }
    } catch {
      setBanner(dataset
        ? `Impossibile aggiornare ora. Mostro le ${dataset.offers.length} offerte salvate del ${humanDate(dataset.refreshedAt)}.`
        : "Impossibile aggiornare ora.");
    } finally { setRefreshing(false); }
  }, [loc, view, sort, search, dataset, showToast]);

  const onQuery = (v: string) => {
    setQ(v);
    window.clearTimeout(debounce.current);
    if (v.trim().length < 2) { setSuggests([]); return; }
    debounce.current = window.setTimeout(async () => {
      try { setSuggests((await api.suggest(v.trim())).suggestions); } catch { setSuggests([]); }
    }, 150);
  };

  const submit = useCallback((query = q, macro?: string) => {
    const clean = query.trim();
    window.clearTimeout(debounce.current);
    setSuggests([]);
    if (clean && !macro) setRecent((prev) => [clean, ...prev.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 6));
    void search(clean, sort, macro);
  }, [q, search, sort]);

  const goHome = () => { setView({ kind: "home" }); setResults(null); setQ(""); setSuggests([]); };

  const gps = async () => {
    try {
      const { Geolocation } = await import("@capacitor/geolocation");
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Posizione GPS" });
      showToast("Posizione GPS attiva.");
      return;
    } catch { /* fallback browser */ }
    navigator.geolocation?.getCurrentPosition(
      (p) => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: "Posizione GPS" }); showToast("Posizione GPS attiva."); },
      () => setBanner("GPS non disponibile o negato: inserisci città o CAP manualmente."),
    );
  };

  const addToList = useCallback((o: ApiOffer) => {
    setList((prev) => {
      const ex = prev.find((i) => i.offer.id === o.id);
      return ex
        // Aggiorna anche il negozio: vale il più vicino al momento dell'aggiunta.
        ? prev.map((i) => i.offer.id === o.id ? { ...i, offer: o, qty: i.qty + 1, done: false } : i)
        : [...prev, { offer: o, qty: 1, addedAt: new Date().toISOString(), done: false }];
    });
    showToast("Aggiunto alla lista.");
  }, [showToast]);

  const inList = useMemo(() => new Set(list.map((i) => i.offer.id)), [list]);
  const macroCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const stores = dataset?.stores ?? [];
    for (const o of dataset?.offers ?? []) {
      // Distanza dal negozio reale più vicino della catena (se noto).
      if (nearestDistanceKm(o, loc.lat, loc.lng, stores) <= radius) {
        counts.set(o.macro, (counts.get(o.macro) ?? 0) + 1);
      }
    }
    return counts;
  }, [dataset, loc, radius]);
  const chips = useMemo(() => {
    const seen = new Set<string>();
    return [...recent, ...FREQUENT].filter((c) => {
      const k = c.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 6);
  }, [recent]);
  const listCount = list.reduce((s, i) => s + i.qty, 0);
  const statusDot = banner ? "warn" : dataset ? "ok" : "info";

  const searchBox = (sticky: boolean) => (
    <div className={`search-wrap ${sticky ? "sticky" : ""}`}>
      <div className="search-box">
        <Search size={20} aria-hidden />
        <input
          value={q} onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Latte, ricotta, pasta…"
          aria-label="Cerca un prodotto"
          enterKeyHint="search"
        />
        {q && (
          <button className="clear-btn" onClick={() => { setQ(""); setSuggests([]); }} aria-label="Svuota ricerca">
            <X size={18} />
          </button>
        )}
      </div>
      {!!suggests.length && (
        <div className="suggest" role="listbox" aria-label="Suggerimenti">
          {suggests.map((s) => (
            <button key={s.atomic} onClick={() => { setQ(s.atomic); submit(s.atomic); }}>
              <span><b>{s.atomic}</b> · {s.macro}</span><span>{s.count} offerte</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">Offerte<span>·Roma</span></div>
        <div className="top-actions">
          <button className="icon-btn" onClick={doRefresh} disabled={refreshing}
            aria-label={refreshing ? "Aggiornamento in corso" : "Aggiorna offerte"}>
            <RefreshCw size={20} className={refreshing ? "spin" : ""} aria-hidden />
            <span className={`status-dot ${statusDot}`} aria-hidden />
          </button>
          <button className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Impostazioni">
            <SlidersHorizontal size={20} aria-hidden />
          </button>
        </div>
      </header>

      {tab === "home" && view.kind === "results" ? (
        <>
          <div className="results-head">
            <button className="icon-btn" onClick={goHome} aria-label="Torna alla home"><ArrowLeft size={20} /></button>
            <div className="results-search">{searchBox(false)}</div>
          </div>
          {banner && (
            <div className="banner" role="alert">
              <span>{banner}</span>
              <button onClick={doRefresh} disabled={refreshing}>Riprova</button>
            </div>
          )}
          <h1 className="results-title">
            {view.macro ?? (view.query ? `Offerte per “${view.query}”` : "Offerte vicino a te")}
          </h1>
          {results && (
            <SearchResults
              offers={results} sort={sort}
              onSort={(s) => { setSort(s); void search(view.query, s, view.macro); }}
              onSelect={setSelected} onAdd={addToList} inList={inList}
            />
          )}
        </>
      ) : tab === "home" ? (
        <>
          <LocationBar
            label={loc.label} radiusKm={radius}
            onRadius={(r) => setRadius(r)}
            onGps={gps}
            onManual={(city, cap) => setLoc({ ...ROMA, label: `${city}${cap ? ", " + cap : ""}` })}
          />
          <section className="hero-search">
            <h1>Cosa ti serve oggi?</h1>
            {searchBox(true)}
            <div className="chip-row" aria-label="Ricerche frequenti">
              {chips.map((c) => (
                <button key={c} className="chip" onClick={() => { setQ(c); submit(c); }}>{c}</button>
              ))}
            </div>
          </section>

          {banner ? (
            <div className="banner" role="alert">
              <span>{banner}</span>
              <button onClick={doRefresh} disabled={refreshing}>Riprova</button>
            </div>
          ) : dataset ? (
            <p className="micro-status">
              Aggiornato {updatedLabel(dataset.refreshedAt)} · {dataset.offers.length} offerte
              {dataset.stores?.length ? ` · ${dataset.stores.length} negozi` : ""}
            </p>
          ) : null}

          <div className="section-title">Categorie</div>
          <div className="bento">
            {MACRO.map((m) => {
              const count = macroCounts.get(m.name) ?? 0;
              return (
                <button key={m.name} className={`macro-card ${count === 0 ? "empty-cat" : ""}`}
                  onClick={() => { setQ(""); submit("", m.name); }}
                  aria-label={`${m.name}, ${count === 0 ? "nessuna offerta" : `${count} offerte`}`}>
                  <span className="emoji" aria-hidden>{m.emoji}</span>
                  <span className="name">{m.name}</span>
                  <span className="sub">{count === 0 ? "Nessuna offerta" : `${count} ${count === 1 ? "offerta" : "offerte"}`}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <h1 className="page-title">Lista della spesa</h1>
          <ShoppingList
            items={list}
            onRemove={(id) => setList((p) => p.filter((i) => i.offer.id !== id))}
            onClear={() => setList([])}
            onToggle={(id) => setList((p) => p.map((i) => i.offer.id === id ? { ...i, done: !i.done } : i))}
            onShareResult={showToast}
          />
        </>
      )}

      {selected && (
        <OfferDetail offer={selected} onClose={() => setSelected(null)} onAdd={addToList} added={inList.has(selected.id)} />
      )}
      {settingsOpen && (
        <SettingsSheet
          dataset={dataset} theme={theme} onTheme={setTheme}
          onClose={() => setSettingsOpen(false)}
          onRefresh={() => void doRefresh()}
        />
      )}

      <div className="tabbar-gradient" aria-hidden />
      <nav className="tabbar" aria-label="Navigazione principale">
        <button className={tab === "home" ? "active" : ""} onClick={() => setTab("home")} aria-current={tab === "home"}>
          <Home size={18} aria-hidden /> Home
        </button>
        <button className={tab === "list" ? "active" : ""} onClick={() => setTab("list")} aria-current={tab === "list"}>
          <ShoppingBasket size={18} aria-hidden /> Lista ({listCount})
        </button>
      </nav>
      <div className="toast" role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
