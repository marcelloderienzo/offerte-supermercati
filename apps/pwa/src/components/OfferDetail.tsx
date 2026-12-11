import type { ApiOffer } from "../lib/api";
import { eur, mapsUrl, daysLeft } from "../lib/api";

interface Props { offer: ApiOffer; onClose: () => void; onAdd: (o: ApiOffer) => void; }

export default function OfferDetail({ offer: o, onClose, onAdd }: Props) {
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={o.product}>
        <h2>{o.product}</h2>
        <div style={{ color: "var(--muted)" }}>{o.brand} · {o.format} · {o.atomic} — {o.macro}</div>
        <div className="hero-price" style={{ color: "var(--text)" }}>{eur(o.price)}
          {o.oldPrice ? <span className="old">{eur(o.oldPrice)}</span> : ""}
          {o.discountPct ? <span className="tag"> -{o.discountPct}%</span> : null}
        </div>
        <div className="kv"><span>Prezzo normalizzato</span><span>{eur(o.pricePerUnit)} {o.pricePerUnitLabel}</span></div>
        <div className="kv"><span>Supermercato</span><span>{o.store.chain} — {o.store.name}</span></div>
        <div className="kv"><span>Indirizzo</span><span>{o.store.address}, {o.store.city} {o.store.cap}</span></div>
        <div className="kv"><span>Distanza</span><span>{o.store.distanceKm ?? "?"} km</span></div>
        <div className="kv"><span>Validità volantino</span><span>{o.validFrom} → {o.validTo} ({daysLeft(o.validTo)} gg)</span></div>
        <div className="kv"><span>Fonte</span><span>{o.source === "demo" ? "Demo (seed locale)" : "PromoQui"}</span></div>
        <div className="row">
          <a className="btn btn-ghost" style={{ textAlign: "center", textDecoration: "none", color: "var(--text)" }} href={mapsUrl(o)} target="_blank" rel="noreferrer">🧭 Navigatore</a>
          <button className="btn btn-primary" onClick={() => { onAdd(o); onClose(); }}>+ Aggiungi alla lista</button>
        </div>
        <button className="btn btn-ghost" style={{ width: "100%", marginTop: 10 }} onClick={onClose}>Chiudi</button>
      </div>
    </>
  );
}
