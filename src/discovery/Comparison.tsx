/**
 * The full comparison surface: two or three areas, one metric per row, every figure read straight
 * from the discovery index.
 *
 * Data discipline, in the order it matters:
 *   - A metric is only compared when an area carries it. A null stays null and renders as "—"
 *     with the reason it is missing; it is never coerced to zero and never guessed.
 *   - The closed-sales window belongs to each area. Where the windows differ, the header says by
 *     how much and every column prints its own window, rather than implying one shared period.
 *   - Home types are not mixed silently: this surface compares the all-homes digest and says so.
 *     (ComparisonProps carries no home-type filter, so a condo-only comparison cannot be offered
 *     from here; see the handoff note.)
 *   - Commute is only compared to a destination every area actually measured, preferring the
 *     city-core leg (Downtown LA).
 *   - The reader's selected lifestyle filters are judged per area with the same criteria `rank()`
 *     produces; unknown stays "Not measured" and is never shown as a miss.
 */

import { Fragment, useEffect, useMemo, useRef } from "react";
import type { ComparisonProps } from "../features/contracts";
import type { DiscoveryEntry, MarketDigest } from "./types";
import { EMPTY_FILTERS, type Filters } from "../interaction/types";
import { judge, type CriterionState } from "./rank";
import { LIFESTYLES, lifestyleLabel } from "./lifestyle";
import { count, days, money, percent } from "../lib/format";

/* ------------------------------------------------------------------ model */

export type ComparisonCell = {
  /** The figure, or "—" when the area has none. */
  text: string;
  /** Why the figure is missing. Null when there is a figure. */
  reason: string | null;
  /** The evidence line under the value, e.g. the figure a filter was judged on. */
  note?: string | null;
  /** For filter rows: how the area was judged. Absent on plain metric rows. */
  state?: CriterionState;
};

export type ComparisonRow = {
  id: string;
  label: string;
  /** What the row measures, shown once under the label. */
  hint: string | null;
  cells: ComparisonCell[];
};

export type ComparisonGroup = { id: string; label: string; rows: ComparisonRow[] };

const present = (text: string): ComparisonCell => ({ text, reason: null });
const absent = (reason: string): ComparisonCell => ({ text: "—", reason });

/** "Oct 14, 2025" from the index's ISO dates, read in UTC so no timezone shifts the day. */
export function formatDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export type ComparisonPeriod = {
  text: string;
  /** True only when every area's window is the same pair of dates. */
  identical: boolean;
  /** How far apart the windows start or end, in days. Null when no area has a window. */
  spreadDays: number | null;
};

/** The period the medians cover, stated honestly when the areas do not share one. */
export function comparisonPeriod(entries: DiscoveryEntry[]): ComparisonPeriod {
  const windows = entries
    .map((entry) => entry.market.window)
    .filter((window): window is { from: string; to: string } => window != null);
  if (windows.length === 0) return { text: "No closed-sales window in this area's data", identical: false, spreadDays: null };
  const froms = windows.map((window) => Date.parse(window.from));
  const tos = windows.map((window) => Date.parse(window.to));
  const spread = Math.max((Math.max(...froms) - Math.min(...froms)) / 86_400_000, (Math.max(...tos) - Math.min(...tos)) / 86_400_000);
  const spreadDays = Math.round(spread);
  if (spreadDays === 0 && windows.length === entries.length) {
    return { text: `Closed sales, ${formatDay(windows[0].from)} to ${formatDay(windows[0].to)}`, identical: true, spreadDays: 0 };
  }
  return {
    text: `Each area's own 12-month window; they start and end within ${spreadDays} day${spreadDays === 1 ? "" : "s"} of each other`,
    identical: false,
    spreadDays,
  };
}

/** The first destination every area measured, preferring the city core (Downtown LA). */
export function sharedCommute(entries: DiscoveryEntry[]): string | null {
  if (entries.length === 0) return null;
  const destinations = (kinds: string[] | null) =>
    entries.map(
      (entry) =>
        new Set(
          (entry.commute ?? [])
            .filter((leg) => kinds == null || (leg.kind != null && kinds.includes(leg.kind)))
            .map((leg) => leg.to)
            .filter((to): to is string => Boolean(to)),
        ),
    );
  // The core leg first: Downtown LA is the one destination every area is measured to, so the
  // commute row compares the city-centre drive rather than whichever destination happens to come
  // first in the data. Fall back to any destination every area shares.
  for (const kinds of [["core"], ["core", "downtown"], null] as const) {
    const sets = destinations(kinds as string[] | null);
    const common = [...sets[0]].filter((to) => sets.every((set) => set.has(to)));
    if (common.length > 0) return common.includes("Downtown LA") ? "Downtown LA" : common[0];
  }
  return null;
}

function marketRow(
  entries: DiscoveryEntry[],
  id: string,
  label: string,
  hint: string | null,
  read: (digest: MarketDigest) => string | null,
): ComparisonRow {
  return {
    id,
    label,
    hint,
    cells: entries.map((entry) => {
      const digest = entry.market.all;
      if (!digest) return absent("No closed sales in this area's data");
      const text = read(digest);
      return text == null ? absent("Not recorded for this area") : present(text);
    }),
  };
}

const AMENITY_ROWS: Array<{ key: string; label: string }> = [
  { key: "grocery", label: "Grocery stores" },
  { key: "park", label: "Parks" },
  { key: "cafe", label: "Cafés" },
  { key: "beach", label: "Beaches" },
  { key: "rail", label: "Rail stations" },
];

const HAZARD_ROWS: Array<{ key: string; label: string }> = [
  { key: "shareInFloodZone", label: "Inside a flood zone" },
  { key: "shareInHighFireZone", label: "Inside a high fire zone" },
  { key: "shareInLiquefaction", label: "On liquefaction ground" },
];

/**
 * One row per lifestyle filter the reader has selected, judged per area with the same criteria
 * `rank()` uses, so a card in the list and this table never disagree. Unknown data stays "Not
 * measured" and is never shown as a miss.
 */
export function filterGroups(entries: DiscoveryEntry[], filters: Filters): ComparisonGroup[] {
  if (entries.length === 0 || filters.lifestyle.length === 0) return [];
  const judged = entries.map((entry) => judge(entry, filters));
  const rows: ComparisonRow[] = filters.lifestyle.map((id) => {
    const criterionId = `lifestyle-${id}`;
    const label = judged.map((j) => j.criteria.find((c) => c.id === criterionId)?.label).find((text): text is string => Boolean(text)) ?? lifestyleLabel(id);
    return {
      id: `filter-${criterionId}`,
      label,
      hint: LIFESTYLES.find((item) => item.id === id)?.hint ?? null,
      cells: judged.map((j) => {
        const criterion = j.criteria.find((c) => c.id === criterionId);
        if (!criterion || criterion.state === "unknown") {
          return { text: "Not measured", reason: null, note: criterion?.evidence ?? "Not measured for this area", state: "unknown" as const };
        }
        if (criterion.state === "met") return { text: "✓ Met", reason: null, note: criterion.evidence, state: "met" as const };
        return { text: "Not met", reason: null, note: criterion.evidence, state: "missed" as const };
      }),
    };
  });
  return [{ id: "filters", label: "Your filters", rows }];
}

/** Every comparable metric, grouped, in the order the comparison surface draws them. */
export function comparisonRows(entries: DiscoveryEntry[], filters: Filters = EMPTY_FILTERS): ComparisonGroup[] {
  if (entries.length === 0) return [];

  const destination = sharedCommute(entries);
  const commute: ComparisonRow = {
    id: "commute",
    label: destination ? `Drive to ${destination}` : "Drive to a shared destination",
    hint: destination
      ? "Minutes, driving, without traffic (OSRM on OpenStreetMap)."
      : "These areas share no commute destination in the data, so no drive time is compared.",
    cells: entries.map((entry) => {
      if (!destination) return absent("No shared destination");
      const leg = (entry.commute ?? []).find((item) => item.to === destination);
      if (!leg) return absent("Not measured from this area");
      if (leg.minutes == null) return absent("No drive time recorded");
      return present(`${Math.round(leg.minutes)} min`);
    }),
  };

  const active: ComparisonRow = {
    id: "active",
    label: "For sale now",
    hint: "Tracked only where the active-listing feed has run for that area.",
    cells: entries.map((entry) => {
      const listings = entry.inventory.activeListings;
      if (listings == null) {
        return absent(entry.inventory.activeCoverage === "unknown" ? "Not tracked here" : "None reported");
      }
      return present(count(listings));
    }),
  };

  const walkability: ComparisonRow = {
    id: "walk",
    label: "Walkability at homes",
    hint: "EPA National Walkability Index, median block group at homes, out of 20.",
    cells: entries.map((entry) => {
      const value = entry.walkability?.medianAtHomes;
      return value == null ? absent("Not measured for this area") : present(`${value.toFixed(1)} / 20`);
    }),
  };

  const quiet: ComparisonRow = {
    id: "quiet",
    label: "Homes under 50 dB",
    hint: "Share of homes in the quiet band of the U.S. DOT national noise map.",
    cells: entries.map((entry) => {
      const value = entry.noise?.shareQuiet;
      return value == null ? absent("Not measured for this area") : present(percent(value));
    }),
  };

  // Beach proximity: the share of homes within a mile (1,600 m) of the coast. Null means the
  // area was not measured, and stays "—" with that reason; it is never drawn as 0%.
  const beachShare: ComparisonRow = {
    id: "beach-share",
    label: "Homes within a mile of the beach",
    hint: "Share of homes with a beach inside 1,600 m, straight-line distance. No figure means the area was not measured, not that the share is zero.",
    cells: entries.map((entry) => {
      const value = entry.amenities?.shareNearBeach1600m;
      return value == null ? absent("Not measured for this area") : present(percent(value));
    }),
  };

  const amenities: ComparisonRow[] = AMENITY_ROWS.map(({ key, label }) => ({
    id: `amenity-${key}`,
    label,
    hint: null,
    cells: entries.map((entry) => {
      if (!entry.amenities) return absent("No amenity data for this area");
      const value = entry.amenities.counts[key];
      return value == null ? absent("Not counted for this area") : present(count(value));
    }),
  }));

  const hazards: ComparisonRow[] = HAZARD_ROWS.map(({ key, label }, position) => ({
    id: `hazard-${key}`,
    label,
    hint: position === 0 ? "Share of homes inside each mapped zone (FEMA, CAL FIRE, California Geological Survey)." : null,
    cells: entries.map((entry) => {
      const value = entry.hazards?.stats[key];
      return value == null ? absent("Not measured for this area") : present(percent(value));
    }),
  }));

  return [
    ...filterGroups(entries, filters),
    {
      id: "market",
      label: "Closed sales",
      rows: [
        marketRow(entries, "median", "Median sale price", null, (digest) => (digest.medianPrice == null ? null : money(digest.medianPrice))),
        marketRow(entries, "ppsf", "Median $/sqft", null, (digest) => (digest.medianPpsf == null ? null : money(digest.medianPpsf, false))),
        marketRow(entries, "dom", "Days on market", "Median days from listing to contract.", (digest) =>
          digest.medianDom == null ? null : days(digest.medianDom),
        ),
        marketRow(entries, "sale-to-list", "Sale-to-list", "Median final price as a share of the last list price.", (digest) =>
          digest.medianSaleToList == null ? null : percent(digest.medianSaleToList, 1),
        ),
        marketRow(entries, "sales", "Sales in the window", "Closed sales the medians above are computed from.", (digest) =>
          digest.count == null ? null : count(digest.count),
        ),
      ],
    },
    { id: "inventory", label: "Inventory", rows: [active] },
    { id: "around", label: "Getting around", rows: [commute, walkability, quiet] },
    { id: "amenities", label: "Within reach", rows: [beachShare, ...amenities] },
    { id: "hazards", label: "Hazard exposure", rows: hazards },
  ];
}

/** Every source behind the compared figures, deduplicated, for the footnote. */
export function comparisonSources(entries: DiscoveryEntry[]): string[] {
  const all = entries.flatMap((entry) => [
    entry.sources.sales,
    entry.amenities?.source,
    entry.hazards?.sources.flood,
    entry.hazards?.sources.fire,
    entry.hazards?.sources.seismic,
    entry.sources.routes,
    entry.walkability?.source,
    entry.noise?.source,
  ]);
  return [...new Set(all.filter((source): source is string => Boolean(source)))];
}

/* ------------------------------------------------------------------ view */

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Comparison({ index, ids, onRemove, onAdd, onClose, onInspect, filters = EMPTY_FILTERS }: ComparisonProps) {
  const entries = useMemo(
    () => ids.map((id) => index.entries.find((entry) => entry.slug === id)).filter((entry): entry is DiscoveryEntry => Boolean(entry)),
    [index, ids],
  );
  const groups = useMemo(() => comparisonRows(entries, filters), [entries, filters]);
  const period = useMemo(() => comparisonPeriod(entries), [entries]);
  const sources = useMemo(() => comparisonSources(entries), [entries]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  // Escape closes this surface and nothing else: it is the topmost view while it is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // Focus lands on Close, Tab stays inside, and closing puts focus back where it came from.
  useEffect(() => {
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const target = returnTo.current;
    return () => {
      if (target && target.isConnected) target.focus();
    };
  }, []);

  const trapTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="disc-cmp" role="dialog" aria-modal="true" aria-labelledby="disc-cmp-title">
      <div className="disc-cmp-panel" ref={panelRef} onKeyDown={trapTab}>
        <header className="disc-cmp-head">
          <div className="disc-cmp-heading">
            <p className="disc-kicker">Compare</p>
            <h2 id="disc-cmp-title" className="disc-cmp-title">
              {entries.length === 0
                ? "Nothing to compare yet"
                : `${entries.length} neighborhood${entries.length === 1 ? "" : "s"}, side by side`}
            </h2>
            <p className="disc-cmp-period">{period.text}</p>
            <p className="disc-cmp-basis">
              All home types together: the all-homes median, not houses and condos separately. Every figure is the area's own closed-sales
              median for the window above.
            </p>
          </div>
          <button ref={closeRef} type="button" className="disc-icon-btn" onClick={onClose} aria-label="Close the comparison">
            ×
          </button>
        </header>

        {entries.length === 0 ? (
          <div className="disc-cmp-empty">
            <p>No areas are in the comparison. Add one from the results list.</p>
            <button type="button" className="disc-btn disc-btn-ghost" onClick={onAdd}>
              Add an area
            </button>
          </div>
        ) : (
          <div className="disc-cmp-scroll">
            <table className="disc-cmp-table">
              <caption className="disc-sr">Neighborhood comparison, one metric per row and one area per column</caption>
              <thead>
                <tr>
                  <td className="disc-cmp-corner" />
                  {entries.map((entry) => (
                    <th key={entry.slug} scope="col" className="disc-cmp-area">
                      <span className="disc-cmp-area-name">{entry.name}</span>
                      <span className="disc-cmp-area-region">{entry.region ?? "Los Angeles"}</span>
                      <span className="disc-cmp-area-window">
                        {entry.market.window ? `${formatDay(entry.market.window.from)} – ${formatDay(entry.market.window.to)}` : "No window"}
                      </span>
                      <span className="disc-cmp-area-actions">
                        <button
                          type="button"
                          className="disc-mini"
                          onClick={() => onInspect(entry.slug)}
                          title={`Fly to ${entry.name}; the comparison stays open`}
                        >
                          Inspect on map
                        </button>
                        <button
                          type="button"
                          className="disc-mini disc-mini-quiet"
                          onClick={() => onRemove(entry.slug)}
                          aria-label={`Remove ${entry.name} from the comparison`}
                        >
                          Remove
                        </button>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <Fragment key={group.id}>
                    <tr className="disc-cmp-grouprow">
                      <th scope="colgroup" colSpan={entries.length + 1}>
                        {group.label}
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="disc-cmp-label">
                          <span className="disc-cmp-label-text">{row.label}</span>
                          {row.hint && <span className="disc-cmp-hint">{row.hint}</span>}
                        </th>
                        {row.cells.map((cell, position) => (
                          <td
                            key={entries[position].slug}
                            className={["disc-cmp-cell", cell.reason ? "is-missing" : "", cell.state ? `is-${cell.state}` : ""].filter(Boolean).join(" ")}
                          >
                            <span className="disc-cmp-value">{cell.text}</span>
                            {cell.note && <span className="disc-cmp-note">{cell.note}</span>}
                            {cell.reason && <span className="disc-cmp-reason">{cell.reason}</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <footer className="disc-cmp-foot">
          {entries.length > 0 && entries.length < 3 && (
            <button type="button" className="disc-btn disc-btn-ghost" onClick={onAdd}>
              Add another area
            </button>
          )}
          {sources.length > 0 && (
            <p className="disc-cmp-sources">
              <span className="disc-kicker">Sources</span> {sources.join(" · ")}
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}
