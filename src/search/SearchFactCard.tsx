import { money } from "../lib/format";
import { listingUrl } from "../links";
import type { PropertyRecord } from "../property/types";
import type { MlsCandidate } from "./client";

export function SearchFactCard({ candidate, home, onClose, on3d }: { candidate: MlsCandidate; home: PropertyRecord; onClose: () => void; on3d: () => void }) {
  const status = candidate.statusLabel ?? (home.status === "for sale" ? "For sale" : "Sold");
  const address = candidate.addressSuppressed ? "Address withheld by MLS" : candidate.address.full || "Address unavailable";
  const photo = candidate.photos[0]?.url;
  return (
    <aside className="search-fact" data-prop-surface="expanded" aria-labelledby="search-fact-title">
      {photo && <img src={photo} alt="" />}
      <button type="button" className="search-fact-close" onClick={onClose} aria-label="Close MLS fact card">×</button>
      <div className="search-fact-body">
        <span className={`prop-status ${home.status === "sold" ? "is-sold" : "is-sale"}`}>{status}</span>
        <h2 id="search-fact-title">{money(home.price, false)}</h2>
        <p className="search-fact-address">{address}</p>
        <dl>
          {candidate.beds !== null && <><dt>Beds</dt><dd>{candidate.beds}</dd></>}
          {candidate.baths !== null && <><dt>Baths</dt><dd>{candidate.baths}</dd></>}
          {candidate.sqft !== null && <><dt>Living area</dt><dd>{candidate.sqft.toLocaleString()} ft²</dd></>}
          {candidate.yearBuilt !== null && <><dt>Built</dt><dd>{candidate.yearBuilt}</dd></>}
          {candidate.daysOnMarket !== null && <><dt>Days on market</dt><dd>{candidate.daysOnMarket}</dd></>}
          {candidate.propertySubType && <><dt>Type</dt><dd>{candidate.propertySubType}</dd></>}
        </dl>
        {candidate.remarks && <p className="search-fact-remarks">{candidate.remarks}</p>}
        <div className="search-fact-actions">
          <button type="button" onClick={on3d}>Open photorealistic 3D</button>
          <a href={listingUrl(candidate.listingId)} target="_blank" rel="noreferrer">View full listing ↗</a>
        </div>
        <small>Live MLS address result · listing {candidate.listingId}</small>
      </div>
    </aside>
  );
}
