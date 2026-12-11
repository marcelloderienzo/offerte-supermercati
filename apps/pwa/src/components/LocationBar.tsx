import { useState } from "react";

interface Props {
  label: string;
  radiusKm: number;
  onRadius: (km: number) => void;
  onGps: () => void;
  onManual: (city: string, cap: string) => void;
}
const RADII = [1, 3, 5, 10];

export default function LocationBar({ label, radiusKm, onRadius, onGps, onManual }: Props) {
  const [manual, setManual] = useState("");
  return (
    <div className="location-card">
      <div className="location-row">
        <span aria-hidden>📍</span>
        <input
          value={manual}
          placeholder={label}
          onChange={(e) => setManual(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && manual.trim()) {
              const capMatch = manual.match(/\b\d{5}\b/);
              onManual(manual.replace(/\b\d{5}\b/, "").replace(/,/g, "").trim() || "Roma", capMatch?.[0] ?? "");
            }
          }}
          aria-label="Città o CAP"
        />
        <button className="btn btn-ghost" onClick={onGps}>GPS</button>
      </div>
      <div className="radius-row" role="group" aria-label="Raggio di ricerca">
        {RADII.map((r) => (
          <button key={r} className={`chip ${radiusKm === r ? "active" : ""}`} onClick={() => onRadius(r)}>
            {r} km
          </button>
        ))}
        <span className="radius-label">
          Raggio: {radiusKm} km
        </span>
      </div>
    </div>
  );
}
