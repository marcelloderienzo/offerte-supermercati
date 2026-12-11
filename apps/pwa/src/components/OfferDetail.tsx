import { X, Navigation, Plus, Check, ExternalLink } from "lucide-react";
import type { ApiOffer } from "../lib/api";
import { mapsUrl } from "../lib/api";
import { eur, ppuLabel, distLabel, expiryLabel, humanDate, displayTitle, cleanBrand, cleanAddress } from "../lib/format";

interface Props { offer: ApiOffer; onClose: () => void; onAdd: (o: ApiOffer) => void; added: boolean; }

export default function OfferDetail({ offer: o, onClose, onAdd, added }: Props) {
  const realStore = o.store.estimated === false;
  const address = cleanAddress(o.store.chain, o.store.address, o.store.city);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet detail-sheet" role="dialog" aria-modal="true" aria-label={displayTitle(o)}>
        <div className="sheet-handle" aria-hidden />
        <button className="sheet-close" onClick={onClose} aria-label="Chiudi dettaglio"><X size={20} /></button>
        {o.brand && <div className="brand">{cleanBrand(o.brand).toUpperCase()}</div>}
        <h2>{displayTitle(o)}</h2>
        <div className="pmeta">{o.format} · {o.atomic} — {o.macro}</div>
        <div className="detail-price">
          {eur(o.price)}
          {o.oldPrice ? <s className="old">{eur(o.oldPrice)}</s> : null}
          {o.discountPct ? <span className="tag">-{o.discountPct}%</span> : null}
        </div>
        <span className="ppu-pill">{ppuLabel(o)}</span>
        <div className="kv"><span>Supermercato</span><span>{o.store.chain}</span></div>
        {address && (
          <div className="kv"><span>Indirizzo</span><span>{address}{o.store.cap || o.store.city ? `, ${[o.store.cap, o.store.city].filter(Boolean).join(" ")}` : ""}</span></div>
        )}
        <div className="kv">
          <span>{realStore ? "Negozio più vicino" : "Distanza stimata"}</span>
          <span>{distLabel(o.store.distanceKm, o.store.estimated)}</span>
        </div>
        <div className="kv">
          <span>Validità</span>
          <span>{o.validFrom ? `Dal ${humanDate(o.validFrom)} ` : ""}{expiryLabel(o.validTo).toLowerCase()}</span>
        </div>
        {o.sourceUrl && (
          <a className="source-link" href={o.sourceUrl} target="_blank" rel="noreferrer">
            Vedi fonte volantino <ExternalLink size={14} aria-hidden />
          </a>
        )}
        <div className="sheet-footer">
          <a className="btn btn-ghost btn-link" href={mapsUrl(o)} target="_blank" rel="noreferrer">
            <Navigation size={18} aria-hidden /> Indicazioni
          </a>
          <button className="btn btn-primary" onClick={() => onAdd(o)}>
            {added ? <><Check size={18} aria-hidden /> In lista · aggiungi</> : <><Plus size={18} aria-hidden /> Aggiungi alla lista</>}
          </button>
        </div>
      </div>
    </>
  );
}
