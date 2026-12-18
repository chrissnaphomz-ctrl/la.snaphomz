import { useState } from "react";
import { money } from "../lib/format";
import { PRICE_BANDS as BANDS } from "../lib/priceBands";
import type { Neighborhood } from "../types";

/** Monthly bars: real counts from `market.monthly`, one bar per month. */
function MonthlyBars({ data }: { data: Neighborhood }) {
  const rows = data.market.monthly;
  const most = Math.max(1, ...rows.map((r) => r.count));
  const first = rows[0]?.month ?? "";
  const last = rows[rows.length - 1]?.month ?? "";
  return (
    <figure className="dp-chart">
      <figcaption>
        <strong>Sales per month</strong>
        <span>{first} to {last}</span>
      </figcaption>
      <div className="dp-bars" role="img" aria-label={`Sales per month: ${rows.map((r) => `${r.month} ${r.count}`).join(", ")}`}>
        {rows.map((r) => (
          <div key={r.month} className="dp-bar" title={`${r.month}: ${r.count} sales, median ${money(r.medianPrice)}`}>
            <span className="dp-bar-fill" style={{ height: `${Math.round((r.count / most) * 100)}%` }} />
            <span className="dp-bar-num">{r.count}</span>
            <span className="dp-bar-tag">{r.month.slice(5)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

/** Horizontal bars: how many closed sales fall in each price band, counted from `sales`. */
function PriceBands({ data }: { data: Neighborhood }) {
  // The for-sale homes the 3D map labels: the nearest 50 active listings, the same set the chips show.
  const listed = (data.active ?? []).slice(0, 50);
  const counts = BANDS.map((band) => listed.filter((s) => s[2] >= band.from && s[2] < band.to).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const most = Math.max(1, ...counts);
  return (
    <figure className="dp-chart">
      <figcaption>
        <strong>Price of homes on the map</strong>
        <span>{total.toLocaleString("en-US")} for sale</span>
      </figcaption>
      <ul className="dp-hbars">
        {BANDS.map((band, i) => (
          <li key={band.label}>
            <span className="dp-hbar-label">{band.label}</span>
            <span className="dp-hbar-track">
              <span className="dp-hbar-fill" style={{ width: `${Math.round((counts[i] / most) * 100)}%` }} />
            </span>
            <span className="dp-hbar-num">{counts[i]}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Donut: the split of closed sales by property kind, from the `kind` field of each sale row. */
function KindSplit({ data }: { data: Neighborhood }) {
  const houses = data.sales.filter((s) => s[4] === 0).length;
  const condos = data.sales.filter((s) => s[4] === 1).length;
  const other = data.sales.filter((s) => s[4] !== 0 && s[4] !== 1).length;
  const total = Math.max(1, houses + condos + other);
  const slices = [
    { label: "Houses", count: houses, colour: "#dcf763" },
    { label: "Condos and townhomes", count: condos, colour: "#60a5fa" },
    { label: "Other", count: other, colour: "#fb923c" },
  ].filter((s) => s.count > 0);
  // SVG arc segments on a circle of radius 40 (circumference ~251.3).
  const circumference = 2 * Math.PI * 40;
  let offset = 0;
  return (
    <figure className="dp-chart dp-donut-wrap">
      <figcaption>
        <strong>Property type</strong>
        <span>{total.toLocaleString("en-US")} sales</span>
      </figcaption>
      <div className="dp-donut-row">
        <svg viewBox="0 0 100 100" className="dp-donut" role="img" aria-label={slices.map((s) => `${s.label} ${s.count}`).join(", ")}>
          <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="14" />
          {slices.map((s) => {
            const length = (s.count / total) * circumference;
            const dash = `${length} ${circumference - length}`;
            const el = (
              <circle key={s.label} cx="50" cy="50" r="40" fill="none" stroke={s.colour} strokeWidth="14" strokeDasharray={dash} strokeDashoffset={-offset} transform="rotate(-90 50 50)" />
            );
            offset += length;
            return el;
          })}
        </svg>
        <ul className="dp-legend">
          {slices.map((s) => (
            <li key={s.label}>
              <i style={{ background: s.colour }} aria-hidden="true" />
              <span>{s.label}</span>
              <b>{s.count.toLocaleString("en-US")}</b>
              <small>{Math.round((s.count / total) * 100)}%</small>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** Pie: how residents get to work, from the ACS commute shares in `census.commute`. */
function CommutePie({ data }: { data: Neighborhood }) {
  const c = data.census;
  if (!c) return null;
  const slices = [
    { label: "Drive", share: c.commute.drove, colour: "#dcf763" },
    { label: "Work from home", share: c.commute.workFromHome, colour: "#60a5fa" },
    { label: "Walk", share: c.commute.walked, colour: "#34d399" },
    { label: "Transit", share: c.commute.transit, colour: "#fb923c" },
  ].filter((s) => s.share > 0);
  const circumference = 2 * Math.PI * 40;
  let offset = 0;
  return (
    <figure className="dp-chart">
      <figcaption>
        <strong>How residents get to work</strong>
        <span>ACS, {c.population.toLocaleString("en-US")} people</span>
      </figcaption>
      <div className="dp-donut-row">
        <svg viewBox="0 0 100 100" className="dp-donut" role="img" aria-label={slices.map((s) => `${s.label} ${Math.round(s.share * 100)}%`).join(", ")}>
          <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="14" />
          {slices.map((s) => {
            const length = s.share * circumference;
            const el = (
              <circle key={s.label} cx="50" cy="50" r="40" fill="none" stroke={s.colour} strokeWidth="14" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 50 50)" />
            );
            offset += length;
            return el;
          })}
        </svg>
        <ul className="dp-legend">
          {slices.map((s) => (
            <li key={s.label}>
              <i style={{ background: s.colour }} aria-hidden="true" />
              <span>{s.label}</span>
              <b>{Math.round(s.share * 100)}%</b>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** Line: the FHFA house price index for the neighborhood's ZIP codes, one point per year. */
function PriceIndexLine({ data }: { data: Neighborhood }) {
  const series = data.market.trend?.series ?? [];
  if (series.length < 2) return null;
  const width = 300;
  const height = 110;
  const values = series.map((p) => p.index);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => (i / (series.length - 1)) * width;
  const y = (v: number) => height - 10 - ((v - min) / Math.max(1e-9, max - min)) * (height - 24);
  const line = series.map((p, i) => `${x(i).toFixed(1)},${y(p.index).toFixed(1)}`).join(" ");
  const trend = data.market.trend;
  return (
    <figure className="dp-chart">
      <figcaption>
        <strong>House price index</strong>
        <span>{trend?.label} · FHFA</span>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} className="dp-line" role="img" aria-label={`House price index ${series[0].year} to ${series[series.length - 1].year}`}>
        <polyline points={line} fill="none" stroke="#dcf763" strokeWidth="2.5" strokeLinejoin="round" />
        {series.map((p, i) => (
          <circle key={p.year} cx={x(i)} cy={y(p.index)} r="2.5" fill="#dcf763">
            <title>{`${p.year}: ${p.index.toFixed(0)}`}</title>
          </circle>
        ))}
        <text x="0" y={height - 1} className="dp-axis">{series[0].year}</text>
        <text x={width} y={height - 1} textAnchor="end" className="dp-axis">{series[series.length - 1].year}</text>
      </svg>
      <div className="dp-line-note">
        {trend?.change5y != null && <span>{`+${(trend.change5y * 100).toFixed(0)}% in five years`}</span>}
        {trend?.change10y != null && <span>{`+${(trend.change10y * 100).toFixed(0)}% in ten years`}</span>}
      </div>
    </figure>
  );
}

/** Bars: the shares of homes near amenities, walkability and noise, from the neighborhood file. */
function AreaBars({ data }: { data: Neighborhood }) {
  const candidates: Array<{ label: string; share: number | null }> = [
    { label: "Near a grocery (800 m)", share: data.pois?.stats.shareNearGrocery800m ?? null },
    { label: "Near a park (400 m)", share: data.pois?.stats.shareNearPark400m ?? null },
    { label: "Near a café (400 m)", share: data.pois?.stats.shareNearCafe400m ?? null },
    { label: "Near the beach (1.6 km)", share: data.pois?.stats.shareNearBeach1600m ?? null },
    { label: "Walkable blocks", share: data.walkability?.shareWalkable ?? null },
    { label: "Quiet (under 65 dB)", share: data.noise?.stats.shareQuiet ?? null },
  ];
  const rows = candidates.filter((row): row is { label: string; share: number } => row.share !== null);
  if (rows.length === 0) return null;
  return (
    <figure className="dp-chart">
      <figcaption>
        <strong>Daily life nearby</strong>
        <span>share of homes</span>
      </figcaption>
      <ul className="dp-hbars">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="dp-hbar-label dp-wide">{row.label}</span>
            <span className="dp-hbar-track">
              <span className="dp-hbar-fill" style={{ width: `${Math.round(row.share * 100)}%`, background: "#dcf763" }} />
            </span>
            <span className="dp-hbar-num">{Math.round(row.share * 100)}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Links to where each figure comes from, so a reader can check it. */
function SourceLinks() {
  const links: Array<{ label: string; href: string }> = [
    { label: "Census (ACS) figures", href: "https://data.census.gov/" },
    { label: "FHFA house price index", href: "https://www.fhfa.gov/data/hpi" },
    { label: "School directory (CDE)", href: "https://www.cde.ca.gov/ds/si/ds/" },
    { label: "Driving routes (OpenStreetMap)", href: "https://www.openstreetmap.org/" },
  ];
  return (
    <div className="dp-links">
      <strong>Sources</strong>
      <ul>
        {links.map((link) => (
          <li key={link.label}>
            <a href={link.href} target="_blank" rel="noreferrer">{link.label} ↗</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The reader's numbers, all on the right. It opens and closes so the map underneath can be seen
 * and moved around; closed, it leaves a single tab that reopens it.
 */
/** A short, plain statement of what each chapter's charts are showing, written per chapter id. */
const EXPLAIN: Record<string, string> = {
  homes: "Every closed sale in the last 12 months. The bars are sales per month; the bands are the price of homes now for sale on this map; the ring is the house-or-condo split.",
  trend: "The long view of prices: the FHFA house price index for this area's ZIP codes, then sales per month and how the local market splits by property type.",
  places: "What is around here. The bars are the share of homes within walking reach of a grocery, a park, a café or the beach, plus how walkable and how quiet the blocks are.",
  schools: "Who lives here, from the Census: how residents get to work and the income and ownership figures behind the area.",
  risks: "The hazards drawn on the map, and the neighbourhood context that sits beside them: who lives here and how they travel.",
  closing: "The area at a glance, so the numbers you have just read can be checked against each other.",
};

export function DataPanel({ data, headline, stats, question, chapterId }: {
  data: Neighborhood;
  headline: string;
  stats: Array<{ value: string; label: string; note?: string }>;
  question?: string;
  chapterId?: string;
}) {
  const [open, setOpen] = useState(true);
  const explain = (chapterId && EXPLAIN[chapterId]) || EXPLAIN.homes;
  return (
    <aside className={`data-panel ${open ? "is-open" : "is-closed"}`} aria-label="Neighborhood numbers">
      <button type="button" className="dp-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? "Hide numbers →" : "← Show numbers"}
      </button>
      {open && (
        <div className="dp-body">
          {question && <p className="dp-question">{question}</p>}
          <h3 className="dp-headline">{headline}</h3>
          <p className="dp-explain">{explain}</p>
          <MonthlyBars data={data} />
          <PriceBands data={data} />
          <KindSplit data={data} />
          <PriceIndexLine data={data} />
          <CommutePie data={data} />
          <AreaBars data={data} />
          <SourceLinks />
          <div className="dp-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="dp-stat">
                <span className="dp-stat-value">{stat.value}</span>
                <span className="dp-stat-label">{stat.label}</span>
                {stat.note && <span className="dp-stat-note">{stat.note}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
