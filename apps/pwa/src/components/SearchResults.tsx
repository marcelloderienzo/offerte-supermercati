import type { ApiOffer } from "../lib/api";
import { eur, daysLeft } from "../lib/api";

type Sort = "best" | "nearest" | "expiring";
interface Props {
  offers: ApiOffer[];
  sort: Sort;
  onSort: (s: Sort) => void;
  onSelect: (o: ApiOffer) => void;
}

export default function SearchResults({ offers, sort, onSort, onSelect }: Props) {
  if (!offers.length) return <p className="empty">Nessuna offerta trovata in questo raggio.<br />Prova ad allargare il raggio o a cercare un altro prodotto.</p>;
  const [best, ...rest] = offers;
  return (
    <div>
      <div className="hero-offer" role="button" tabIndex={0} onClick={() => onSelect(best)} onKeyDown={(e) => e.key === "Enter" && onSelect(best)}>
        <div className="kicker">🏆 Migliore offerta</div>
        <h2>{best.product}</h2>
        <div className="meta">{best.brand} · {best.format} · {best.store.chain} — {best.store.name}</div>
        <div className="hero-price">{eur(best.price)} <small>{best.oldPrice ? <s style={{ opacity: .7, fontSize: 18 }}>{eur(best.oldPrice)}</s> : ""}</small></div>
        <span className="hero-ppu">{eur(best.pricePerUnit)} {best.pricePerUnitLabel}</span>
        <div className="meta" style={{ marginTop: 8 }}>📍 {best.store.distanceKm ?? "?"} km · ⏳ scade tra {daysLeft(best.validTo)} gg</div>
      </div>

      <div className="sort-row">
        {([["best", "Prezzo più basso €/kg-L"], ["nearest", "Più vicino a me"], ["expiring", "In scadenza"]] as [Sort, string][]).map(([k, label]) => (
          <button key={k} className={`chip ${sort === k ? "active" : ""}`} onClick={() => onSort(k)}>{label}</button>
        ))}
      </div>

      {rest.map((o) => (
        <button key={o.id} className="offer-card" onClick={() => onSelect(o)}>
          <div className="info">
            <div className="pname">{o.product}</div>
            <div className="pmeta">{o.brand} · {o.format} · {o.store.chain} — {o.store.name}</div>
            <div className="pmeta">📍 {o.store.distanceKm ?? "?"} km · fino al {o.validTo}</div>
            {daysLeft(o.validTo) <= 3 && <span className="tag warn">In scadenza tra {daysLeft(o.validTo)} gg</span>}
            {o.discountPct ? <span className="tag">-{o.discountPct}%</span> : null}
          </div>
          <div>
            <div className="price">{eur(o.price)}{o.oldPrice ? <span className="old">{eur(o.oldPrice)}</span> : ""}</div>
            <div className="ppu">{eur(o.pricePerUnit)} {o.pricePerUnitLabel}</div>
          </div>
        </button>
      ))}
    </div>
  );
}
