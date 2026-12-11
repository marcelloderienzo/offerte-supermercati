import type { ApiOffer } from "../lib/api";
import { eur } from "../lib/api";

export interface ListItem { offer: ApiOffer; qty: number; addedAt: string; }

interface Props { items: ListItem[]; onRemove: (id: string) => void; onClear: () => void; }

/** Raggruppa per supermercato: prima il più conveniente (totale più basso), poi il più vicino. */
export default function ShoppingList({ items, onRemove, onClear }: Props) {
  if (!items.length) return <p className="empty">La lista è vuota.<br />Cerca un prodotto e tocca “+ Aggiungi alla lista”.</p>;
  const groups = new Map<string, { store: string; distance: number; items: ListItem[]; total: number }>();
  for (const it of items) {
    const key = `${it.offer.store.chain} — ${it.offer.store.name}`;
    const g = groups.get(key) ?? { store: key, distance: it.offer.store.distanceKm ?? 999, items: [], total: 0 };
    g.items.push(it); g.total += it.offer.price * it.qty;
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => a.total - b.total || a.distance - b.distance);
  const grand = items.reduce((s, it) => s + it.offer.price * it.qty, 0);
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span className="list-total">Totale stimato {eur(grand)}</span>
        <button className="btn btn-ghost" onClick={onClear}>Svuota</button>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>Raggruppato per supermercato: prima il più conveniente, poi il più vicino.</p>
      {sorted.map((g) => (
        <div key={g.store} style={{ marginBottom: 16 }}>
          <div className="section-title">{g.store} · {eur(g.total)} · {g.distance} km</div>
          {g.items.map(({ offer, qty }) => (
            <div key={offer.id} className="offer-card" style={{ cursor: "default" }}>
              <div className="info">
                <div className="pname">{offer.product} {qty > 1 ? `× ${qty}` : ""}</div>
                <div className="pmeta">{offer.brand} · {offer.format} · {eur(offer.pricePerUnit)} {offer.pricePerUnitLabel}</div>
              </div>
              <div>
                <div className="price">{eur(offer.price * qty)}</div>
                <button className="btn btn-ghost" style={{ marginTop: 6 }} onClick={() => onRemove(offer.id)}>Rimuovi</button>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
