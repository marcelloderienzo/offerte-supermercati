import { useMemo, useState } from "react";
import { X, ChevronDown, ChevronUp, Sun, Moon, MonitorSmartphone } from "lucide-react";
import {
  api, getGithubUsername, isValidGithubUsername, setGithubUsername,
  type DatasetInfo,
} from "../lib/api";
import { updatedLabel } from "../lib/format";

export type Theme = "light" | "dark" | "system";
interface Props {
  dataset: DatasetInfo | null;
  theme: Theme;
  onTheme: (t: Theme) => void;
  onClose: () => void;
  onRefresh: () => void;
}

const KNOWN_UNAVAILABLE = ["Coop", "Tuodì", "Aldi"];

export default function SettingsSheet({ dataset, theme, onTheme, onClose, onRefresh }: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [username, setUsername] = useState(() => getGithubUsername());
  const [testMsg, setTestMsg] = useState("");
  const [testing, setTesting] = useState(false);

  const chainCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of dataset?.offers ?? []) map.set(o.store.chain, (map.get(o.store.chain) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [dataset]);
  const unavailable = useMemo(() => {
    const failed = new Set(dataset?.failedChains ?? []);
    return KNOWN_UNAVAILABLE.filter((c) => failed.has(c) || !chainCounts.some(([name]) => name === c));
  }, [dataset, chainCounts]);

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

        <div className="field-label">Offerte</div>
        <p className="hint">
          {dataset
            ? `Aggiornate ${updatedLabel(dataset.refreshedAt)} · ${dataset.offers.length} offerte a ${dataset.city}.`
            : "Caricamento…"}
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
      </div>
    </>
  );
}
