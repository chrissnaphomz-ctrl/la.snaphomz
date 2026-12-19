import {Credit} from "../navigation/Credit";
/**
 * The home panel: everything known about one selected home, and nothing invented.
 *
 * Desktop: a translucent column on the right of the map. Phone: a bottom sheet with three states
 * (collapsed, half, expanded) whose content scrolls inside itself and never moves the map.
 *
 * The dataset carries a point, a price, a size, a bed count, a type and a month. Everything else —
 * baths, year built, photos, remarks, schools, the agent — exists only when the optional MLS detail
 * answers, and a section it cannot fill is dropped rather than filled with a plausible value. A
 * closed sale is never described as available: it says "Sold for", never "Asking".
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { saleKindName } from "../components/SaleTeasers";
import type { NearbyCategoryId, PropertyPanelProps, RouteSummary, RouteTarget } from "../features/contracts";
import { money } from "../lib/format";
import { distanceM } from "../lib/geo";
import { googleAvailable } from "../lib/config";
import { prefersReducedMotion } from "../map/camera";
import { PIN_PULSE_EVENT } from "./PropertyPin";
import type { DetailState, PropertyDetail, PropertyRecord } from "./types";
// The feature's own stylesheet, imported here so the panel carries its look wherever it is mounted.
import "./styles.css";

/* ------------------------------------------------------------------ small pieces */

const NEARBY_LABELS: Record<NearbyCategoryId, string> = {
  grocery: "Groceries",
  cafe: "Cafés",
  restaurant: "Restaurants",
  park: "Parks",
  beach: "Beach",
  rail: "Rail",
  school: "Schools",
};

const NEARBY_ORDER: NearbyCategoryId[] = ["grocery", "cafe", "restaurant", "park", "beach", "rail", "school"];

const MODE_LABELS: Record<RouteSummary["mode"], string> = {
  driving: "Driving",
  walking: "Walking",
  transit: "Transit",
  bicycling: "Bicycling",
};

/** "Nov 26, 2026" for an ISO timestamp; the raw string when it is not a date. */
function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function distanceLabel(metres: number): string {
  if (!Number.isFinite(metres)) return "";
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`;
}

function factsLine(home: PropertyRecord): string {
  return [
    home.beds > 0 ? `${home.beds} bd` : "",
    home.sqft > 0 ? `${home.sqft.toLocaleString()} sqft` : "",
    saleKindName(home.kind),
  ]
    .filter(Boolean)
    .join(" · ");
}

function Section({ id, title, aside, children }: { id: string; title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="prop-section" data-section={id}>
      <div className="prop-section-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="prop-row">
      <span className="prop-row-label">
        {label}
        {note && <em>{note}</em>}
      </span>
      <span className="prop-row-value">{value}</span>
    </div>
  );
}

/** Top-level physical facts, arranged as a scan-friendly grid without filling absent values. */
function HomeFactsGrid({ home, state }: { home: PropertyRecord; state: DetailState }) {
  const detail = state.status === "ready" ? state.detail : null;
  const facts = [
    home.beds > 0 ? { label: "Beds", value: home.beds.toLocaleString() } : null,
    detail?.bathsText ? { label: "Baths", value: detail.bathsText } : detail?.baths != null ? { label: "Baths", value: detail.baths.toLocaleString() } : null,
    home.sqft > 0 ? { label: "Living area", value: `${home.sqft.toLocaleString()} ft²` } : null,
    detail?.lotSqft != null ? { label: "Lot size", value: `${Math.round(detail.lotSqft).toLocaleString()} ft²` } : null,
    detail?.yearBuilt != null ? { label: "Year built", value: detail.yearBuilt.toLocaleString() } : null,
    { label: "Home type", value: detail?.propertySubType || detail?.propertyType || saleKindName(home.kind) },
  ].filter((fact): fact is { label: string; value: string } => fact !== null);

  if (facts.length === 0) return null;
  return (
    <section className="prop-home-facts" aria-label="Home facts">
      {facts.map((fact) => (
        <span key={fact.label}>
          <strong>{fact.value}</strong>
          <small>{fact.label}</small>
        </span>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------------ detail sections */

/**
 * Everything that exists only behind the optional MLS detail. While it loads, a skeleton; when it
 * cannot load, one quiet line saying why. No value is ever guessed to fill a gap.
 */
function DetailSections({ state }: { state: DetailState }) {
  if (state.status === "loading") {
    return (
      <Section id="detail" title="From the MLS" aside={<span className="prop-aside">loading</span>}>
        <div className="prop-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="prop-note" role="status">
          Asking the MLS for this listing's detail.
        </p>
      </Section>
    );
  }
  if (state.status === "unavailable") {
    return (
      <Section id="detail" title="From the MLS" aside={<span className="prop-aside">not loaded</span>}>
        <p className="prop-note">{state.reason}</p>
        <p className="prop-note">
          The panel shows only what the cached dataset carries: price, size, beds, type, month and the point on the map.
        </p>
      </Section>
    );
  }
  if (state.status !== "ready") return null;

  const d: PropertyDetail = state.detail;
  const rows: React.ReactNode[] = [];
  if (d.status) rows.push(<Row key="status" label="MLS status" value={d.status} />);
  if (d.listingDate) rows.push(<Row key="listed" label="Listing date" value={shortDate(d.listingDate)} />);
  if (d.daysOnMarket !== null) rows.push(<Row key="dom" label="Days on market" value={`${Math.round(d.daysOnMarket)}`} />);
  if (d.pricePerSqFt !== null) rows.push(<Row key="ppsf" label="Price per ft²" value={`$${Math.round(d.pricePerSqFt).toLocaleString()}`} />);
  if (d.bathsText) rows.push(<Row key="baths" label="Baths" value={d.bathsText} />);
  else if (d.baths !== null) rows.push(<Row key="baths" label="Baths" value={`${d.baths}`} />);
  if (d.yearBuilt !== null) rows.push(<Row key="year" label="Year built" value={`${d.yearBuilt}`} />);
  if (d.lotSqft !== null) rows.push(<Row key="lot" label="Lot size" value={`${Math.round(d.lotSqft).toLocaleString()} ft²`} />);
  if (d.hoaFee !== null && d.hoaFee > 0) rows.push(<Row key="hoa" label="HOA fee" note="listing sheet" value={money(d.hoaFee, false)} />);
  if (d.propertySubType) rows.push(<Row key="subtype" label="Type" value={d.propertySubType} />);
  else if (d.propertyType) rows.push(<Row key="type" label="Type" value={d.propertyType} />);

  const assessor = d.assessor;
  const assessorRows: React.ReactNode[] = [];
  if (assessor) {
    if (assessor.assessedValue !== null) assessorRows.push(<Row key="assessed" label="Assessed value" note="county roll" value={money(assessor.assessedValue, false)} />);
    if (assessor.lastSalePrice !== null) {
      assessorRows.push(<Row key="lastSale" label="Last sale" note={shortDate(assessor.lastSaleDate) ?? undefined} value={money(assessor.lastSalePrice, false)} />);
    }
    if (assessor.floodZone) assessorRows.push(<Row key="flood" label="FEMA flood zone" value={assessor.floodZone} />);
  }

  const agent = d.agent;
  const hasAgent = Boolean(agent && (agent.name || agent.office || agent.phone));

  return (
    <>
      {d.photos.length > 0 && (
        <Section id="photos" title="Photos" aside={<span className="prop-aside">from the MLS listing</span>}>
          <div className="prop-shots">
            {d.photos.slice(0, 6).map((src, index) => (
              <figure key={`${src}-${index}`}>
                <img src={src} alt={`Listing photo ${index + 1}`} loading="lazy" referrerPolicy="no-referrer" />
              </figure>
            ))}
          </div>
          {d.photoCount > Math.min(d.photos.length, 6) && (
            <p className="prop-note">
              {d.photoCount.toLocaleString()} photos on the listing · {Math.min(d.photos.length, 6)} shown here.
            </p>
          )}
        </Section>
      )}

      {rows.length > 0 && (
        <Section id="detail" title="From the MLS" aside={<span className="prop-aside">listing sheet</span>}>
          <div className="prop-rows">{rows}</div>
        </Section>
      )}

      {d.remarks && (
        <Section id="remarks" title="The listing says">
          <p className="prop-remarks">{d.remarks}</p>
          <p className="prop-note">Written by the listing agent, not by SnapHomz.</p>
        </Section>
      )}

      {assessorRows.length > 0 && (
        <Section id="assessor" title="County records">
          <div className="prop-rows">{assessorRows}</div>
          <p className="prop-note">An assessment is a tax basis, not an appraisal.</p>
        </Section>
      )}

      {d.schools.length > 0 && (
        <Section id="schools" title="Schools on the listing" aside={<span className="prop-aside">per the MLS</span>}>
          <ul className="prop-schools">
            {d.schools.map((school) => (
              <li key={`${school.kind}-${school.name}`}>
                <span className="prop-school-kind">{school.kind || "—"}</span>
                <span>
                  <strong>{school.name}</strong>
                  {school.level && <em>{school.level}</em>}
                </span>
              </li>
            ))}
          </ul>
          <p className="prop-note">Ratings, distance and attendance boundaries are not in this dataset.</p>
        </Section>
      )}

      {hasAgent && agent && (
        <Section id="agent" title="Listing agent" aside={<span className="prop-aside">from the MLS</span>}>
          <div className="prop-rows">
            {agent.name && <Row label="Agent" value={agent.name} />}
            {agent.office && <Row label="Office" value={agent.office} />}
            {agent.phone && (
              <Row
                label="Phone"
                value={<a href={`tel:${agent.phone.replace(/[^\d+]/g, "")}`}>{agent.phone}</a>}
              />
            )}
          </div>
        </Section>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ route summary */

function RouteBlock({ route }: { route: RouteSummary }) {
  const updated = shortDate(route.updatedAt);
  const figures = [
    route.minutes !== null ? `${Math.round(route.minutes)} min` : null,
    route.km !== null ? `${route.km.toFixed(route.km < 10 ? 1 : 0)} km` : null,
  ].filter(Boolean);
  return (
    <Section id="route" title="Route" aside={<span className="prop-aside">{MODE_LABELS[route.mode]}</span>}>
      <p className="prop-route-line">
        <strong>{figures.length > 0 ? figures.join(" · ") : "No time or distance yet"}</strong>
        {route.label && <span>{route.label}</span>}
      </p>
      {route.basis === "estimate" && (
        <p className="prop-note is-warn">Estimated from straight-line distance, not a routed drive time.</p>
      )}
      {route.basis === "provider" && <p className="prop-note">{route.provider} · Road route</p>}
      {updated && <p className="prop-note">Updated {updated}.</p>}
    </Section>
  );
}

/* ------------------------------------------------------------------ route targets */

/**
 * Where a route could go from here. The destinations are real records from the same neighborhood
 * dataset — the homes nearest this one — so a route is always between two points that exist, and the
 * panel never names a place it cannot show on the map.
 */
function RouteTargets({
  home,
  neighborhood,
  onPick,
}: {
  home: PropertyRecord;
  neighborhood: PropertyPanelProps["neighborhood"];
  onPick: (target: RouteTarget) => void;
}) {
  const targets = useMemo<RouteTarget[]>(() => {
    const here: [number, number] = [home.lon, home.lat];
    return [...neighborhood.active, ...neighborhood.sales]
      .filter((other) => other.id !== home.id)
      .map((other) => ({
        target: { id: other.id, name: other.address || "Home in this dataset", address: other.address, lon: other.lon, lat: other.lat },
        metres: distanceM(here, [other.lon, other.lat]),
      }))
      .sort((a, b) => a.metres - b.metres)
      .slice(0, 5)
      .map((entry) => entry.target);
  }, [home, neighborhood.active, neighborhood.sales]);

  return (
    <div className="prop-nearby-menu" role="group" aria-label="Route destinations">
      <p className="prop-note">
        {targets.length > 0
          ? "Route from this home to another in the dataset. Times are estimates unless a directions provider answers."
          : "There is no other home in this neighborhood's dataset to route to."}
      </p>
      <div className="prop-nearby-chips">
        {targets.map((target) => (
          <button key={target.id} type="button" className="prop-chip" onClick={() => onPick(target)}>
            {target.address || "Unnamed home"}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ nearby homes */

type NearbyHome = { home: PropertyRecord; metres: number };

function NearbyList({
  home,
  neighborhood,
  onSelectHome,
}: {
  home: PropertyRecord;
  neighborhood: PropertyPanelProps["neighborhood"];
  onSelectHome: (home: PropertyRecord) => void;
}) {
  const [all, setAll] = useState(false);
  // Nearby means nearby context, not only inventory: active homes come first, and closed sales stay
  // available as explicitly labelled historical comparisons.
  const pool = [...neighborhood.active, ...neighborhood.sales];
  const nearby = useMemo<NearbyHome[]>(() => {
    const here: [number, number] = [home.lon, home.lat];
    return pool
      .filter((other) => other.id !== home.id)
      .map((other) => ({ home: other, metres: distanceM(here, [other.lon, other.lat]) }))
      .sort((a, b) => a.metres - b.metres);
  }, [home, pool]);

  if (nearby.length === 0) {
    return (
      <Section id="nearby" title="Nearby homes" aside={<span className="prop-aside">{neighborhood.name}</span>}>
        <p className="prop-note">This neighborhood's dataset carries no other homes.</p>
      </Section>
    );
  }

  const shown = all ? nearby : nearby.slice(0, 6);
  const soldCount = nearby.filter((entry) => entry.home.status === "sold").length;
  const saleCount = nearby.length - soldCount;

  return (
    <Section
      id="nearby"
      title="Nearby homes"
      aside={<span className="prop-aside">click to fly</span>}
    >
      <p className="prop-note">
        {saleCount > 0 ? `${saleCount} for sale` : "None for sale"}
        {soldCount > 0 ? ` · ${soldCount} closed sale${soldCount === 1 ? "" : "s"}` : ""} in {neighborhood.name}, nearest first.
      </p>
      <ul className="prop-near">
        {shown.map(({ home: other, metres }) => (
          <li key={other.id}>
            <button type="button" className="prop-near-row" onClick={() => onSelectHome(other)}>
              <span className={`prop-near-dot ${other.status === "sold" ? "is-sold" : "is-sale"}`} aria-hidden="true" />
              <span className="prop-near-main">
                <span className="prop-near-address">{other.address || "Address not in this dataset"}</span>
                <span className="prop-near-meta">
                  {other.status === "sold" ? `Sold${other.when ? ` ${other.when}` : ""}` : `For sale${other.when ? ` ${other.when}` : ""}`}
                  {" · "}
                  {distanceLabel(metres)}
                  {other.beds > 0 ? ` · ${other.beds} bd` : ""}
                  {other.sqft > 0 ? ` · ${other.sqft.toLocaleString()} sqft` : ""}
                </span>
              </span>
              <span className="prop-near-price">{money(other.price)}</span>
            </button>
          </li>
        ))}
      </ul>
      {nearby.length > 6 && (
        <button type="button" className="prop-more" onClick={() => setAll((value) => !value)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${nearby.length}`}
        </button>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ the panel */

/** How far a drag must travel before it counts as a change of sheet state. */
const DRAG_STEP = 48;

const SHEET_ORDER: Array<PropertyPanelProps["sheet"]> = ["collapsed", "half", "expanded"];

export function PropertyPanel(props: PropertyPanelProps) {
  const {
    home,
    neighborhood,
    detail,
    sheet,
    onSheet,
    onClose,
    previousLabel,
    onPrevious,
    onNext,
    orbiting,
    onOrbit,
    onStreetView,
    onNearby,
    onNearbySearch,
    onRoute,
    route,routeState,fitRoute,
    onSelectHome,
    saved,
    onSave,
    onShare,
    fullListingUrl,
  } = props;

  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const [nearbyOpen, setNearbyOpen] = useState(true);
  const [placeQuery, setPlaceQuery] = useState("");
  const [routeOpen, setRouteOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const drag = useRef<{ startY: number; from: PropertyPanelProps["sheet"] } | null>(null);
  /** A drag ends with a click on the grip; without this the tap-to-expand handler would undo the drag. */
  const dragged = useRef(false);

  // Focus goes to the panel's heading on open and back to whatever had it on close.
  useEffect(() => {
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus({ preventScroll: true });
    return () => {
      const back = returnTo.current;
      if (back && back.isConnected && typeof back.focus === "function") back.focus({ preventScroll: true });
    };
  }, []);

  // Which section the sheet is showing, for the compact bar on a phone.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const top = element.scrollTop + 48;
      let current = "overview";
      for (const section of Array.from(element.querySelectorAll<HTMLElement>("[data-section]"))) {
        if (section.offsetTop <= top) current = section.dataset.section ?? current;
      }
      setActiveSection(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      element.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [home.id]);

  const stepSheet = useCallback(
    (direction: -1 | 1) => {
      const at = SHEET_ORDER.indexOf(sheet);
      const next = SHEET_ORDER[Math.min(SHEET_ORDER.length - 1, Math.max(0, at + direction))];
      if (next !== sheet) onSheet(next);
    },
    [sheet, onSheet],
  );

  const onGripDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, from: sheet };
    dragged.current = false;
  };
  const onGripMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state) return;
    const dy = event.clientY - state.startY;
    if (dy < -DRAG_STEP) stepSheet(1);
    else if (dy > DRAG_STEP) stepSheet(-1);
    if (Math.abs(dy) >= DRAG_STEP) {
      dragged.current = true;
      drag.current = { startY: event.clientY, from: sheet };
    }
  };
  const onGripUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    drag.current = null;
  };


  const orbitOff = !googleAvailable && prefersReducedMotion();
  const sold = home.status === "sold";
  const address = home.address || "Address not in this dataset";
  const facts = factsLine(home);
  const sectionLabel = activeSection === "overview" ? "Overview" : activeSection.charAt(0).toUpperCase() + activeSection.slice(1);
  const compSnapshot = useMemo(() => {
    const here: [number, number] = [home.lon, home.lat];
    const comps = neighborhood.sales
      .filter((candidate) => candidate.id !== home.id && candidate.kind === home.kind && candidate.price > 0)
      .map((candidate) => ({ home: candidate, metres: distanceM(here, [candidate.lon, candidate.lat]) }))
      .sort((a, b) => a.metres - b.metres)
      .slice(0, 10)
      .map((entry) => entry.home);
    const prices = comps.map((candidate) => candidate.price).sort((a, b) => a - b);
    const middle = Math.floor(prices.length / 2);
    const median = prices.length === 0 ? null : prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
    const perFoot = comps.filter((candidate) => candidate.sqft > 0).map((candidate) => candidate.price / candidate.sqft);
    const averagePerFoot = perFoot.length ? perFoot.reduce((sum, value) => sum + value, 0) / perFoot.length : null;
    const difference = median && median > 0 ? ((home.price - median) / median) * 100 : null;
    return { count: comps.length, median, averagePerFoot, difference };
  }, [home, neighborhood.sales]);

  return (
    <aside
      className={`prop-panel ${sold ? "is-sold" : "is-sale"}`}
      data-prop-surface={sheet}
      data-sheet={sheet}
      aria-labelledby={headingId}
    >
      <div className="prop-sheet-bar">
        <button
          type="button"
          className="prop-grip"
          aria-label={`Property panel, ${sheet}. Drag or use the arrow keys to resize.`}
          aria-expanded={sheet !== "collapsed"}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={onGripUp}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              stepSheet(1);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              stepSheet(-1);
            }
          }}
          onClick={() => {
            // A release after a drag also fires a click; that gesture already chose a state.
            if (dragged.current) {
              dragged.current = false;
              return;
            }
            onSheet(sheet === "expanded" ? "collapsed" : "expanded");
          }}
        >
          <span className="prop-grip-bar" aria-hidden="true" />
        </button>
        <div className="prop-sheet-summary" aria-hidden="true">
          <span className={`prop-status ${sold ? "is-sold" : "is-sale"}`}>{sold ? "Sold" : "For sale"}</span>
          <span className="prop-sheet-price">{money(home.price)}</span>
          <span className="prop-sheet-section">{sectionLabel}</span>
        </div>
      </div>

      <div className="prop-scroll" ref={scroller}>
        <header className="prop-head" data-section="overview">
          <div className="prop-kicker">
            <span className={`prop-status ${sold ? "is-sold" : "is-sale"}`}>{sold ? "Sold" : "For sale"}</span>
            {home.when && <span className="prop-when">{home.when}</span>}
            <button type="button" className="prop-close" onClick={onClose} aria-label="Close this home">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <h2 className="prop-price" id={headingId} ref={heading} tabIndex={-1}>
            <span className="prop-price-label">{sold ? "Sold for" : "Asking"}</span>
            {money(home.price, false)}
          </h2>

          <p className={`prop-address ${home.address ? "" : "is-missing"}`}>{address}</p>
          {facts && <p className="prop-facts">{facts}</p>}

          <button type="button" className="prop-on-map" onClick={() => window.dispatchEvent(new Event(PIN_PULSE_EVENT))}>
            <span className={`prop-on-map-dot ${sold ? "is-sold" : "is-sale"}`} aria-hidden="true" />
            Show its point on the map
          </button>
        </header>

        <HomeFactsGrid home={home} state={detail} />

        {compSnapshot.count > 0 && (
          <section className="prop-market" aria-label="Nearby sales snapshot">
            <div className="prop-market-head">
              <span>Nearby sales snapshot</span>
              <small>same type · nearest 10 max</small>
            </div>
            <div className="prop-market-grid">
              <span><strong>{compSnapshot.count}</strong><small>nearby sales</small></span>
              <span><strong>{compSnapshot.median == null ? "—" : money(compSnapshot.median)}</strong><small>median comp</small></span>
              <span><strong>{compSnapshot.averagePerFoot == null ? "—" : `$${Math.round(compSnapshot.averagePerFoot).toLocaleString()}`}</strong><small>avg $ / ft²</small></span>
            </div>
            {compSnapshot.difference != null && (
              <p>
                This home’s {sold ? "sale price" : "asking price"} is <em>{Math.abs(Math.round(compSnapshot.difference))}% {compSnapshot.difference >= 0 ? "above" : "below"}</em> the median of these nearby sales.
              </p>
            )}
          </section>
        )}

        <div className="prop-actions" role="group" aria-label="Home actions">
          <button type="button" className={`prop-act ${saved ? "is-on" : ""}`} aria-pressed={saved} onClick={onSave}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M12 3.6l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.8l5.9-.9z" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            {saved ? "Saved" : "Save"}
          </button>

          <button type="button" className="prop-act" onClick={onShare}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M9 13.5l6-3M9 10.5l6 3M7 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm14-5.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            Share
          </button>

          <button
            type="button"
            className={`prop-act ${orbiting ? "is-live" : ""}`}
            onClick={onOrbit}
            disabled={orbitOff}
            title={orbitOff ? "Fly Around is off because this device asks for reduced motion." : googleAvailable?"Open photorealistic Google 3D":"Orbit satellite imagery"}
          >
            {orbiting ? (
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M12 4.5c4.4 0 8 2.4 8 5.4s-3.6 5.4-8 5.4c-1.4 0-2.8-.3-3.9-.8L4.5 16l1.2-3.2A5.2 5.2 0 0 1 4 9.9c0-3 3.6-5.4 8-5.4z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <circle cx="12" cy="9.9" r="1.5" fill="currentColor" />
              </svg>
            )}
            {orbiting ? "Stop" : googleAvailable?"3D · Fly Around":"Aerial orbit"}
          </button>

          <button
            type="button"
            className="prop-act"
            onClick={onStreetView}
            title="Open a panorama near the house"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle cx="12" cy="10" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
              <path d="M2.8 19.5c2.2-2.3 5.4-3.6 9.2-3.6s7 1.3 9.2 3.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
            Street View
          </button>

          <button
            type="button"
            className={`prop-act ${nearbyOpen ? "is-on" : ""}`}
            aria-expanded={nearbyOpen}
            onClick={() => setNearbyOpen((value) => !value)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
              <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
            Nearby
          </button>

          <button
            type="button"
            className={`prop-act ${routeOpen ? "is-on" : ""}`}
            onClick={() => setRouteOpen((value) => !value)}
            aria-expanded={routeOpen}
            title="Route from this home. Times are estimates unless a directions provider answers."
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 19V9a3.5 3.5 0 0 1 7 0v6a3.5 3.5 0 0 0 7 0V5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <circle cx="6" cy="19" r="1.8" fill="currentColor" />
            </svg>
            Route
          </button>

          {fullListingUrl && (
            <a className="prop-act prop-act-link" href={fullListingUrl} target="_blank" rel="noreferrer">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-8.5 8.5M18 14v5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7.5A1.5 1.5 0 0 1 5 6h5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              View full listing
            </a>
          )}
        </div>

        {nearbyOpen && (
          <div className="prop-nearby-menu" role="group" aria-label="Nearby places">
            <p className="prop-note">Travel from this home · search for a place or choose a type</p>
            <form className="prop-place-search" onSubmit={(event) => {
              event.preventDefault();
              const query = placeQuery.trim();
              if (!query) return;
              onNearbySearch(query);
              setNearbyOpen(false);
            }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
              <input
                value={placeQuery}
                onChange={(event) => setPlaceQuery(event.target.value)}
                aria-label="Search for a destination"
                placeholder="Search a place or address"
                autoComplete="off"
              />
              <button type="submit" disabled={!placeQuery.trim()}>Find</button>
            </form>
            <div className="prop-nearby-chips">
              {NEARBY_ORDER.map((category) => (
                <button
                  key={category}
                  type="button"
                  className="prop-chip"
                  onClick={() => {
                    onNearby(category);
                    setNearbyOpen(false);
                  }}
                >
                  {NEARBY_LABELS[category]}
                </button>
              ))}
            </div>
          </div>
        )}

        {routeOpen && (
          <RouteTargets
            home={home}
            neighborhood={neighborhood}
            onPick={(target) => {
              onRoute(target);
              setRouteOpen(false);
            }}
          />
        )}

        {routeState==="loading"&&<p role="status">Finding a road route…</p>}
        {routeState==="failed"&&<p role="status">No road route available. Choose another destination or retry.</p>}
        {route && <><RouteBlock route={route} /><button className="prop-route-fit" onClick={fitRoute}>Fit route</button></>}
        {(routeOpen||route)&&<Credit/>}

        <DetailSections state={detail} />

        <NearbyList home={home} neighborhood={neighborhood} onSelectHome={onSelectHome} />

        <Section id="honesty" title="Sold, or for sale?">
          <p className="prop-note">
            {sold
              ? `This home closed${home.when ? ` in ${home.when}` : ""}. A closed sale is history: the panel never treats it as available, and there is no asking price for it.`
              : `This home is listed for sale${home.when ? `, listed ${home.when}` : ""}. The figure above is the asking price, not a sale price.`}
          </p>
          <p className="prop-note">
            {neighborhood.active.length > 0
              ? `${neighborhood.name}'s dataset carries ${neighborhood.active.length} active listing${neighborhood.active.length === 1 ? "" : "s"} and ${neighborhood.sales.length} closed sales.`
              : `${neighborhood.name}'s dataset carries no active listings, only ${neighborhood.sales.length} closed sales. Absent means unknown, not "nothing is for sale".`}
          </p>
          <p className="prop-note">
            What this panel does not know: baths, year built, photos and remarks exist only when the MLS detail loads. The map and its 3D view show
            a yellow assessor-parcel boundary where the county record is available. Distances are straight-line,
            and a radius is not a travel-time boundary.
          </p>
        </Section>

        <footer className="prop-foot">
          <p>
            {sold
              ? "Source: MLS closed sales, last 12 months, one row per sale (via the data extraction team)."
              : "Source: the MLS active listings feed for this neighborhood."}
          </p>
          <p>Photos and facts come from the MLS listing; assessment data is a tax basis, not an appraisal.</p>
          <p className="prop-foot-fine">
            {home.listingId ? `Listing ${home.listingId} · ` : "No listing id in this dataset · "}
            {neighborhood.name}
          </p>
        </footer>
      </div>

      <div className="prop-nav">
        <button type="button" className="prop-nav-btn" onClick={onPrevious} disabled={!previousLabel} title={previousLabel ? previousLabel : "No previous home"}>
          <span aria-hidden="true">←</span>
          <span className="prop-nav-text">{previousLabel ?? "Previous home"}</span>
        </button>
        {onNext && (
          <button type="button" className="prop-nav-btn" onClick={onNext}>
            <span className="prop-nav-text">Next home</span> <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </aside>
  );
}
