import { Trophy, MapPin, Clock, Plus, Check } from "lucide-react";
import type { ApiOffer } from "../lib/api";
import { eur, ppuLabel, distLabel, expiryLabel, displayTitle, cleanBrand, storeLabel, isVerified } from "../lib/format";

export type Sort = "best" | "nearest" | "expiring" | "discount";
interface Props {
  offers: ApiOffer[];
  sort: Sort;
  onSort: (s: Sort) => void;
  onSelect: (o: ApiOffer) => void;
  onAdd: (o: ApiOffer) => void;
  inList: Set<string>;
}

const SORTS: [Sort, string][] = [
  ["best", "Più conveniente (€/kg-L)"],
  ["nearest", "Più vicino"],
  ["expiring", "In scadenza"],
  ["discount", "Sconto %"],
];

function OfferCard({ o, onSelect, onAdd, added }: { o: ApiOffer; onSelect: (o: ApiOffer) => void; onAdd: (o: ApiOffer) => void; added: boolean }) {
  return (
    <div className="offer-card">
      <button className="offer-main" onClick={() => onSelect(o)} aria-label={`${displayTitle(o)}, ${eur(o.price)}`}>
        <div className="info">
          {o.brand && <div className="brand">{cleanBrand(o.brand).toUpperCase()}</div>}
          <div className="pname">{displayTitle(o)}</div>
          <div className="pmeta">{o.format} · {storeLabel(o)}</div>
          <div className="pmeta">
            <MapPin size={13} aria-hidden /> {distLabel(o.store.distanceKm)} · <Clock size={13} aria-hidden /> {expiryLabel(o.validTo)}
          </div>
          {o.discountPct ? <span className="tag">-{o.discountPct}%</span> : null}
        </div>
        <div className="price-block">
          <div className="price">{eur(o.price)}{o.oldPrice ? <span className="old">{eur(o.oldPrice)}</span> : null}</div>
          <div className="ppu">{ppuLabel(o)}</div>
        </div>
      </button>
      <button
        className={`add-btn ${added ? "added" : ""}`}
        onClick={() => onAdd(o)}
        aria-label={added ? `${displayTitle(o)} già in lista, aggiungi un altro` : `Aggiungi ${displayTitle(o)} alla lista`}
      >
        {added ? <Check size={20} /> : <Plus size={20} />}
      </button>
    </div>
  );
}

export default function SearchResults({ offers, sort, onSort, onSelect, onAdd, inList }: Props) {
  const sortRow = (
    <div className="sort-row" role="group" aria-label="Ordina offerte">
      {SORTS.map(([k, label]) => (
        <button key={k} className={`chip ${sort === k ? "active" : ""}`} onClick={() => onSort(k)} aria-pressed={sort === k}>
          {label}
        </button>
      ))}
    </div>
  );
  if (!offers.length) {
    return (
      <div>
        {sortRow}
        <p className="empty">Nessuna offerta trovata in questo raggio.<br />Prova ad allargare il raggio o a cercare un altro prodotto.</p>
      </div>
    );
  }
  const [best, ...rest] = offers;
  const firstPieceIdx = sort === "best" ? rest.findIndex((o) => !isVerified(o)) : -1;
  const verifiedRest = firstPieceIdx === -1 ? rest : rest.slice(0, firstPieceIdx);
  const pieceRest = firstPieceIdx === -1 ? [] : rest.slice(firstPieceIdx);

  return (
    <div>
      {sortRow}
      <div className="hero-offer" role="button" tabIndex={0} onClick={() => onSelect(best)}
        onKeyDown={(e) => e.key === "Enter" && onSelect(best)} aria-label={`Migliore offerta: ${displayTitle(best)}, ${eur(best.price)}`}>
        <div className="hero-top">
          <span className="kicker"><Trophy size={14} aria-hidden /> Migliore offerta</span>
          {best.discountPct ? <span className="discount-badge">-{best.discountPct}%</span> : null}
        </div>
        {best.brand && <div className="hero-brand">{cleanBrand(best.brand).toUpperCase()}</div>}
        <h2>{displayTitle(best)}</h2>
        <div className="meta">{best.format}</div>
        <div className="hero-price">
          {eur(best.price)}
          {best.oldPrice ? <s className="hero-old">{eur(best.oldPrice)}</s> : null}
        </div>
        <span className="hero-ppu">{ppuLabel(best)}</span>
        <div className="hero-footer">
          <span className="meta">
            <MapPin size={14} aria-hidden /> {storeLabel(best)} · {distLabel(best.store.distanceKm)} · <Clock size={14} aria-hidden /> {expiryLabel(best.validTo)}
          </span>
          <button
            className="hero-add"
            onClick={(e) => { e.stopPropagation(); onAdd(best); }}
            aria-label={`Aggiungi ${displayTitle(best)} alla lista`}
          >
            {inList.has(best.id) ? <><Check size={16} /> In lista</> : <><Plus size={16} /> Lista</>}
          </button>
        </div>
      </div>

      {verifiedRest.map((o) => (
        <OfferCard key={o.id} o={o} onSelect={onSelect} onAdd={onAdd} added={inList.has(o.id)} />
      ))}
      {pieceRest.length > 0 && (
        <>
          <div className="section-title">Offerte al pezzo — peso non indicato</div>
          {pieceRest.map((o) => (
            <OfferCard key={o.id} o={o} onSelect={onSelect} onAdd={onAdd} added={inList.has(o.id)} />
          ))}
        </>
      )}
    </div>
  );
}
