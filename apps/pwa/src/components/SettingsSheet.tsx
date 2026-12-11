import { useMemo, useState } from "react";
import { X, ChevronDown, ChevronUp, Sun, Moon, MonitorSmartphone } from "lucide-react";
import {
  api, getGithubUsername, isValidGithubUsername, setGithubUsername,
  type CoverageChain, type DatasetInfo,
} from "../lib/api";
import { updatedLabel, humanDate } from "../lib/format";

export type Theme = "light" | "dark" | "system";
interface Props {
  dataset: DatasetInfo | null;
  theme: Theme;
  onTheme: (t: Theme) => void;
  onClose: () => void;
  onRefresh: () => void;
}

export const APP_VERSION = "1.2.0";

const REASON_LABELS: Record<string, string> = {
  nonRiconosciuto: "Prodotto non riconosciuto",
  prezzoMancante: "Prezzo mancante",
  duplicato: "Duplicati rimossi",
  volantinoScaduto: "Volantino scaduto",
  altro: "Altro",
};
const STATUS_LABEL: Record<CoverageChain["status"], string> = {
  ok: "completa", parziale: "parziale", fallita: "non disponibile",
};
const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const pctLabel = (pct: number) =>
  `${(Math.round(pct * 10) / 10).toString().replace(".", ",").replace(/,0$/, "")}%`;
const deltaLabel = (delta: number) => (delta > 0 ? `+${delta}` : `${delta}`);

/** Motivo in parole povere: niente indirizzi web né testi tecnici lunghi. */
function plainReason(c: CoverageChain): string {
  const r = (c.reason ?? "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  if (!r || r.length > 140) {
    return c.status === "fallita"
      ? "Oggi la fonte di questa catena non si è letta."
      : "Una parte delle offerte non si è letta bene.";
  }
  return r;
}

function ChainRow({ c }: { c: CoverageChain }) {
  const sub: string[] = [];
  if (c.status !== "ok") sub.push(plainReason(c));
  if (c.status === "fallita" && c.lastOkAt) sub.push(`Ultima volta completa: ${humanDate(c.lastOkAt)}`);
  if (c.stores > 0) sub.push(`${c.stores} negozi reali`);
  if (c.flyersFound > 0) sub.push(`volantini letti ${c.flyersFetched} su ${c.flyersFound}`);
  return (
    <div className="cov-row">
      <span className={`cov-dot ${c.status}`} aria-hidden />
      <div className="cov-main">
        <div className="cov-name">
          {c.chain}
          {c.delta !== undefined && c.delta !== 0 && (
            <span className={`cov-delta ${c.delta > 0 ? "pos" : "neg"}`}>{deltaLabel(c.delta)}</span>
          )}
        </div>
        {sub.length > 0 && <div className="cov-sub">{sub.join(" · ")}</div>}
      </div>
      <div className="cov-nums" aria-label={`${c.chain}: ${STATUS_LABEL[c.status]}, ${c.loaded} offerte caricate su ${c.discovered} trovate`}>
        <b>{c.loaded}</b>
        <span>su {c.discovered} trovate</span>
      </div>
    </div>
  );
}

export default function SettingsSheet({ dataset, theme, onTheme, onClose, onRefresh }: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [username, setUsername] = useState(() => getGithubUsername());
  const [testMsg, setTestMsg] = useState("");
  const [testing, setTesting] = useState(false);

  const coverage = dataset?.coverage ?? null;
  const city = coverage?.city || dataset?.city || "Roma";
  const storesCount = dataset?.stores?.length ?? 0;
  const flyers = coverage?.totals.flyers || dataset?.flyers;

  const chainCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of dataset?.offers ?? []) map.set(o.store.chain, (map.get(o.store.chain) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [dataset]);

  // Solo fallback senza coverage: catene fallite non presenti nelle offerte.
  const unavailable = useMemo(() => {
    const present = new Set(chainCounts.map(([name]) => norm(name)));
    const seen = new Set<string>();
    return (dataset?.failedChains ?? [])
      .map((f) => String(f).split(":")[0].trim())
      .filter((name) => {
        const k = norm(name);
        if (!name || present.has(k) || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [dataset, chainCounts]);

  const sectors = useMemo(() => {
    if (!coverage) return [];
    const order = { ok: 0, parziale: 1, fallita: 2 } as const;
    return (["supermercati", "elettronica"] as const)
      .map((sector) => ({
        sector,
        label: sector === "supermercati" ? "Supermercati" : "Elettronica",
        chains: coverage.byChain
          .filter((c) => c.sector === sector)
          .sort((a, b) => order[a.status] - order[b.status] || b.loaded - a.loaded || a.chain.localeCompare(b.chain)),
      }))
      .filter((s) => s.chains.length > 0);
  }, [coverage]);

  const lost = useMemo(
    () => (coverage?.byChain ?? []).filter((c) => c.status === "fallita" || (c.delta !== undefined && c.delta < 0)),
    [coverage],
  );

  const discardReasons = useMemo(() => {
    const agg = new Map<string, number>();
    for (const c of coverage?.byChain ?? []) {
      for (const [key, n] of Object.entries(c.reasons)) {
        const label = REASON_LABELS[key] ?? REASON_LABELS.altro;
        agg.set(label, (agg.get(label) ?? 0) + n);
      }
    }
    return [...agg.entries()].sort((a, b) => b[1] - a[1]);
  }, [coverage]);

  const saveAndTest = async () => {
    const u = username.trim();
    if (u && !isValidGithubUsername(u)) {
      setTestMsg("Nome utente non valido: solo lettere, numeri e trattini.");
      return;
    }
    setGithubUsername(u);
    setTesting(true);
    const r = await api.testConnection(u);
    setTestMsg(r.message);
    setTesting(false);
    if (r.ok) onRefresh();
  };

  const prev = coverage?.previous;

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet settings-sheet" role="dialog" aria-modal="true" aria-label="Impostazioni">
        <div className="sheet-handle" aria-hidden />
        <button className="sheet-close" onClick={onClose} aria-label="Chiudi impostazioni"><X size={20} /></button>
        <h2>Impostazioni</h2>

        <div className="field-label">Tema</div>
        <div className="segmented" role="group" aria-label="Tema">
          {([["light", "Chiaro", Sun], ["dark", "Scuro", Moon], ["system", "Sistema", MonitorSmartphone]] as const).map(
            ([value, label, Icon]) => (
              <button key={value} className={theme === value ? "active" : ""} onClick={() => onTheme(value)} aria-pressed={theme === value}>
                <Icon size={16} aria-hidden /> {label}
              </button>
            ),
          )}
        </div>

        <div className="field-label">Copertura offerte a {city}</div>
        {!dataset ? (
          <p className="hint">Caricamento…</p>
        ) : coverage ? (
          <>
            <div className="coverage-hero">
              <div className="coverage-big">{coverage.totals.loaded}</div>
              <div className="coverage-hero-text">
                offerte caricate su {coverage.totals.uniqueDiscovered ?? coverage.totals.discovered} prodotti diversi trovati ({pctLabel(coverage.totals.coveragePct)})
                {coverage.totals.duplicates ? <div className="hint">+ {coverage.totals.duplicates} duplicati rimossi (stesso prodotto in più volantini)</div> : null}
                {prev && (
                  <div className={`cov-delta-line ${prev.delta < 0 ? "neg" : "pos"}`}>
                    {prev.delta > 0
                      ? `+${prev.delta} rispetto all'ultimo aggiornamento`
                      : prev.delta < 0
                        ? `${prev.delta} offerte rispetto all'ultimo aggiornamento`
                        : "Stesso numero dell'ultimo aggiornamento"}
                  </div>
                )}
              </div>
            </div>
            <p className="hint">
              Aggiornate {updatedLabel(dataset.refreshedAt)}
              {flyers ? ` · ${flyers} volantini` : ""}
              {storesCount ? ` · ${storesCount} negozi reali` : ""}
              {` · catene complete ${coverage.totals.chainsOk}, parziali ${coverage.totals.chainsPartial}, non disponibili ${coverage.totals.chainsFailed}.`}
            </p>
            <p className="hint">
              Contiamo le offerte trovate nelle fonti che riusciamo a leggere: se una
              catena cambia pagina, qui vedi quante ne perdiamo e perché.
            </p>

            {sectors.map(({ sector, label, chains }) => (
              <div key={sector}>
                <div className="cov-sector">{label}</div>
                <div className="coverage">
                  {chains.map((c) => <ChainRow key={`${sector}-${c.chain}`} c={c} />)}
                </div>
              </div>
            ))}

            <div className="cov-sector">Non più caricate</div>
            {lost.length === 0 ? (
              <p className="hint">Nessuna catena persa nell'ultimo aggiornamento.</p>
            ) : (
              <div className="coverage">
                {lost.map((c) => (
                  <div key={`lost-${c.chain}`} className="cov-row">
                    <span className={`cov-dot ${c.status}`} aria-hidden />
                    <div className="cov-main">
                      <div className="cov-name">
                        {c.chain}
                        {c.delta !== undefined && c.delta < 0 && (
                          <span className="cov-delta neg">{deltaLabel(c.delta)}</span>
                        )}
                      </div>
                      <div className="cov-sub">
                        {c.status === "fallita" ? plainReason(c) : "Meno offerte caricate dell'ultimo aggiornamento."}
                        {c.lastOkAt ? ` Ultima volta completa: ${humanDate(c.lastOkAt)}.` : ""}
                      </div>
                    </div>
                    <div className="cov-nums"><b>{c.loaded}</b><span>caricate</span></div>
                  </div>
                ))}
              </div>
            )}

            {discardReasons.length > 0 && (
              <>
                <div className="cov-sector">Perché alcune offerte non sono caricate</div>
                <div className="coverage">
                  {discardReasons.map(([label, n]) => (
                    <div key={label} className="kv"><span>{label}</span><span>{n}</span></div>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="coverage-hero">
              <div className="coverage-big">{dataset.offers.length}</div>
              <div className="coverage-hero-text">
                offerte caricate a {city}
                {flyers ? ` · ${flyers} volantini` : ""}
                {storesCount ? ` · ${storesCount} negozi reali` : ""}
              </div>
            </div>
            <p className="hint">
              Aggiornate {updatedLabel(dataset.refreshedAt)}. Statistica completa non
              ancora disponibile: per ora vedi solo quante offerte ci sono per catena.
            </p>
            <div className="coverage">
              {chainCounts.map(([chain, count]) => (
                <div key={chain} className="kv"><span>{chain}</span><span>{count} offerte</span></div>
              ))}
              {unavailable.map((chain) => (
                <div key={chain} className="kv muted-row"><span>{chain}</span><span>Non disponibile oggi</span></div>
              ))}
            </div>
            {unavailable.length > 0 && (
              <p className="hint">Per {unavailable.join(", ")} oggi non ci sono offerte leggibili dalla fonte: le segnaliamo, non le inventiamo.</p>
            )}
          </>
        )}
        {storesCount > 0 && (
          <p className="hint">Negozi e coordinate: OpenStreetMap (© OpenStreetMap contributors)</p>
        )}

        <button
          className="advanced-toggle"
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
        >
          Avanzate · sorgente dati {advancedOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {advancedOpen && (
          <div className="advanced">
            <p className="hint">
              L'app si aggiorna da sola ogni mattina. Qui puoi solo puntarla a un
              altro archivio offerte, se ne hai uno tuo.
            </p>
            <label className="field-label" htmlFor="github-username">Nome utente GitHub</label>
            <div className="field-row">
              <input
                id="github-username" value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && saveAndTest()}
                placeholder="marcelloderienzo"
                autoCapitalize="none" autoCorrect="off"
                aria-label="Nome utente GitHub"
              />
              <button className="btn btn-ghost" onClick={saveAndTest} disabled={testing}>
                {testing ? "Provo…" : "Salva e testa connessione"}
              </button>
            </div>
            {testMsg && <p className="hint" role="status">{testMsg}</p>}
          </div>
        )}
        <p className="hint version-line">Versione {APP_VERSION}</p>
      </div>
    </>
  );
}
