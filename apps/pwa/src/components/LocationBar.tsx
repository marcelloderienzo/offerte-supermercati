import { useState } from "react";
import { MapPin, ChevronDown, Navigation, X } from "lucide-react";

interface Props {
  label: string;
  radiusKm: number;
  onRadius: (km: number) => void;
  onGps: () => void;
  onManual: (city: string, cap: string) => void;
}
const RADII = [1, 3, 5, 10];

/** Pillola posizione a 1 riga + bottom sheet con GPS, CAP e raggio. */
export default function LocationBar({ label, radiusKm, onRadius, onGps, onManual }: Props) {
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState("");
  const applyManual = () => {
    if (!manual.trim()) return;
    const capMatch = manual.match(/\b\d{5}\b/);
    onManual(manual.replace(/\b\d{5}\b/, "").replace(/,/g, "").trim() || "Roma", capMatch?.[0] ?? "");
    setOpen(false);
  };
  return (
    <>
      <button className="location-pill" onClick={() => setOpen(true)} aria-label={`Posizione: ${label}, entro ${radiusKm} chilometri. Tocca per cambiare`}>
        <MapPin size={16} aria-hidden />
        <span>{label} · entro {radiusKm} km</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <>
          <div className="sheet-backdrop" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Posizione e raggio">
            <div className="sheet-handle" aria-hidden />
            <button className="sheet-close" onClick={() => setOpen(false)} aria-label="Chiudi"><X size={20} /></button>
            <h2>Dove fai la spesa?</h2>
            <button className="btn btn-primary btn-block" onClick={() => { onGps(); setOpen(false); }}>
              <Navigation size={18} aria-hidden /> Usa GPS attuale
            </button>
            <label className="field-label" htmlFor="manual-place">Oppure città o CAP</label>
            <div className="field-row">
              <input
                id="manual-place" value={manual} placeholder={label}
                onChange={(e) => setManual(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyManual()}
                aria-label="Città o CAP"
              />
              <button className="btn btn-ghost" onClick={applyManual}>Applica</button>
            </div>
            <div className="field-label">Raggio di ricerca</div>
            <div className="radius-row" role="group" aria-label="Raggio di ricerca">
              {RADII.map((r) => (
                <button key={r} className={`chip ${radiusKm === r ? "active" : ""}`}
                  onClick={() => onRadius(r)} aria-pressed={radiusKm === r}>
                  {r} km
                </button>
              ))}
            </div>
            <p className="hint">Le distanze sono stimate (~) finché non abbiamo le coordinate esatte di ogni negozio.</p>
          </div>
        </>
      )}
    </>
  );
}
