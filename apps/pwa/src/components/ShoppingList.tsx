import { useMemo, useState } from "react";
import { Share2, Trash2, Check } from "lucide-react";
import type { ApiOffer } from "../lib/api";
import { eur, ppuLabel, distLabel, displayTitle, storeLabel } from "../lib/format";

export interface ListItem { offer: ApiOffer; qty: number; addedAt: string; done?: boolean; }

interface Props {
  items: ListItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onToggle: (id: string) => void;
  onShareResult: (msg: string) => void;
}

export default function ShoppingList({ items, onRemove, onClear, onToggle, onShareResult }: Props) {
  const [sharing, setSharing] = useState(false);
  const { groups, grand, saving } = useMemo(() => {
    const map = new Map<string, { store: string; distance: number; estimated?: boolean; items: ListItem[]; total: number }>();
    for (const it of items) {
      // Raggruppa per negozio (catena + indirizzo): l'offerta porta già il
      // negozio reale più vicino sostituito al momento dell'aggiunta.
      // Liste vecchie senza estimated/address non si rompono: chiave su catena.
      const st = it.offer.store;
      const key = `${st.chain}|${st.address ?? ""}|${st.city ?? ""}`.toLowerCase();
      const g = map.get(key) ?? {
        store: storeLabel(it.offer),
        distance: st.distanceKm ?? 999, estimated: st.estimated, items: [], total: 0,
      };
      g.items.push(it);
      g.total += it.offer.price * it.qty;
      map.set(key, g);
    }
    const groups = [...map.values()]
      .map((g) => ({ ...g, items: [...g.items].sort((a, b) => Number(a.done ?? false) - Number(b.done ?? false)) }))
      .sort((a, b) => a.total - b.total || a.distance - b.distance);
    const grand = items.reduce((s, it) => s + it.offer.price * it.qty, 0);
    const saving = items.reduce(
      (s, it) => s + (it.offer.oldPrice && it.offer.oldPrice > it.offer.price ? (it.offer.oldPrice - it.offer.price) * it.qty : 0), 0);
    return { groups, grand, saving };
  }, [items]);

  if (!items.length) {
    return <p className="empty">La lista è vuota.<br />Cerca un prodotto e tocca “+ Lista”.</p>;
  }

  const share = async () => {
    const lines = ["Lista della spesa — Offerte Roma", ""];
    for (const g of groups) {
      lines.push(`${g.store} — ${eur(g.total)}`);
      for (const { offer, qty, done } of g.items) {
        lines.push(`${done ? "✓" : "•"} ${displayTitle(offer)}${qty > 1 ? ` × ${qty}` : ""} — ${eur(offer.price * qty)}`);
      }
      lines.push("");
    }
    lines.push(`Totale stimato: ${eur(grand)}`);
    const text = lines.join("\n");
    setSharing(true);
    try {
      if (navigator.share) {
        await navigator.share({ title: "Lista della spesa", text });
        onShareResult("Lista condivisa.");
      } else {
        await navigator.clipboard.writeText(text);
        onShareResult("Lista copiata: incollala dove vuoi.");
      }
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        onShareResult("Lista copiata: incollala dove vuoi.");
      } catch { onShareResult("Condivisione non riuscita."); }
    } finally { setSharing(false); }
  };

  return (
    <div>
      <div className="list-head">
        <div>
          <div className="list-total">Totale stimato {eur(grand)}</div>
          {saving > 0 && <div className="list-saving">Risparmi {eur(saving)} sui prezzi precedenti</div>}
        </div>
        <div className="list-actions">
          <button className="btn btn-ghost" onClick={share} disabled={sharing} aria-label="Condividi lista">
            <Share2 size={16} aria-hidden /> Condividi
          </button>
          <button className="btn btn-ghost" onClick={onClear} aria-label="Svuota lista">
            <Trash2 size={16} aria-hidden /> Svuota
          </button>
        </div>
      </div>
      {groups.map((g) => (
        <section key={g.store} className="list-group">
          <div className="section-title">{g.store} · {eur(g.total)}{g.distance < 999 ? ` · ${distLabel(g.distance, g.estimated)}` : ""}</div>
          {g.items.map(({ offer, qty, done }) => (
            <div key={offer.id} className={`offer-card list-card ${done ? "done" : ""}`}>
              <button
                className={`check-btn ${done ? "checked" : ""}`}
                onClick={() => onToggle(offer.id)}
                aria-label={done ? `Segna ${displayTitle(offer)} da prendere` : `Segna ${displayTitle(offer)} nel carrello`}
                aria-pressed={!!done}
              >
                {done && <Check size={22} />}
              </button>
              <div className="info">
                <div className="pname">{displayTitle(offer)}{qty > 1 ? ` × ${qty}` : ""}</div>
                <div className="pmeta">{offer.format} · {ppuLabel(offer)}{done ? " · Nel carrello" : ""}</div>
              </div>
              <div className="price-block">
                <div className="price">{eur(offer.price * qty)}</div>
                <button className="remove-btn" onClick={() => onRemove(offer.id)} aria-label={`Rimuovi ${displayTitle(offer)}`}>
                  Rimuovi
                </button>
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
