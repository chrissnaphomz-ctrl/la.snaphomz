/**
 * The results list: every area that survives the filters, grouped by evidence coverage, with the evidence
 * behind each match.
 *
 * It is presentational. It never ranks, never fetches and never moves the camera: the row calls
 * `onSelect`, the "Fly in" action calls `onOpen`, and hover or keyboard focus only calls
 * `onFocus`, which the map turns into a highlight.
 *
 * A match block appears only when a hard filter is on, and it separates what the data answered
 * from what it could not: a met criterion is solid, an unknown one is highlighted and says so.
 */

import { useEffect, useRef, useState } from "react";
import type { Filters } from "../interaction/types";
import { MAX_COMPARISON } from "../interaction/types";
import type { Match } from "./rank";
import { digestFor } from "./rank";
import { count, money, monthName } from "../lib/format";

export type ResultsPanelProps = {
  entries: Match[];
  filters: Filters;
  focused: string | null;
  selected: string | null;
  onFocus: (slug: string | null) => void;
  onSelect: (slug: string | null) => void;
  compareIds: string[];
  onCompareToggle: (slug: string) => void;
  onOpen: (slug: string) => void;
  collapsed: boolean;
  onToggle: () => void;
};

const ROW = "[data-disc-row] .disc-row";

/** Whether any hard filter is on, which is when a match block has something to say. */
export function filtersActive(filters: Filters): boolean {
  return filters.budgetMax != null || filters.homeType !== "any" || filters.lifestyle.length > 0;
}

export function ResultsPanel({
  entries,
  filters,
  focused,
  selected,
  onFocus,
  onSelect,
  compareIds,
  onCompareToggle,
  onOpen,
  collapsed,
  onToggle,
}: ResultsPanelProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const showMatch = filtersActive(filters);
  const [sort, setSort] = useState("match");
  const ordered = [...entries];
  if (sort === "price") {
    const price = (m: Match) => digestFor(m.entry,filters.homeType).digest?.medianPrice ?? Infinity;
    ordered.sort((a,b) => price(a)-price(b));
  } else if (sort === "name") ordered.sort((a,b)=>a.entry.name.localeCompare(b.entry.name));
  const verified = ordered.filter(m => m.confident);
  const partial = ordered.filter(m => !m.confident);
  const groups = showMatch ? [
    {region: "All filters met", matches: verified},
    {region: "Missing data", matches: partial},
  ].filter(g => g.matches.length) : [{region: "Neighborhoods", matches: ordered}];

  useEffect(() => {
    if (!selected) return;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>(ROW) ?? [])]
      .find(el => el.dataset.slug === selected);
    if (!row) return;
    const details = row.closest("details");
    if (details) details.open = true;
    row.scrollIntoView({block:"nearest"});
  }, [selected]);
  const full = compareIds.length >= MAX_COMPARISON;

  // Arrow keys walk the rows and highlight as they go; Tab keeps its normal order.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!(event.target as HTMLElement).matches(ROW) || !keys.includes(event.key) || !listRef.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>(ROW)].filter(row => row.getClientRects().length);
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    else if (at < 0) next = 0;
    else next = Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));
    event.preventDefault();
    rows[next].focus();
  };

  return (
    <section className={`disc-results ${collapsed ? "is-collapsed" : ""}`} aria-label="Matching neighborhoods">
      <button type="button" className="disc-results-head" onClick={onToggle} aria-expanded={!collapsed} aria-controls="disc-results-body">
        <span className="disc-kicker">
          {showMatch ? `${verified.length} verified · ${partial.length} incomplete` : entries.length === 0 ? "No matches" : `${entries.length} area${entries.length === 1 ? "" : "s"}`}
        </span>
        <span className="disc-results-toggle">
          {collapsed ? "Show" : "Hide"}
          <span className={`disc-caret ${collapsed ? "" : "is-up"}`} aria-hidden="true" />
        </span>
      </button>

      <div id="disc-results-body" className="disc-results-body" hidden={collapsed}>
        {entries.length === 0 ? (
          <p className="disc-results-empty">Nothing in the data meets these filters. Loosen one to see more areas.</p>
        ) : (
          <div className="disc-results-scroll" ref={listRef} onKeyDown={onKeyDown}>
            <label className="fit-order">Sort by
              <select value={sort} onChange={e=>setSort(e.target.value)}>
                <option value="match">Match &amp; sales volume</option>
                <option value="price">Lowest median price</option>
                <option value="name">Neighborhood A–Z</option>
              </select>
            </label>
            {groups.map((group) => {
              const incomplete = group.region === "Missing data";
              const Wrapper = incomplete ? "details" : "section";
              return (
              <Wrapper key={group.region} open={incomplete && !verified.length ? true : undefined} className="disc-group" aria-label={group.region}>
                {incomplete && <summary className="disc-incomplete">{verified.length ? "Other areas" : "No verified matches"} · {partial.length} with missing data</summary>}
                <ul className="disc-list">
                  {group.matches.map((match) => {
                    const entry = match.entry;
                    const { digest, label } = digestFor(entry, filters.homeType);
                    const median = digest?.medianPrice ?? null;
                    const sales = digest?.count ?? null;
                    const comparing = compareIds.includes(entry.slug);
                    return (
                      <li
                        key={entry.slug}
                        data-disc-row=""
                        className="disc-rowwrap"
                        onMouseEnter={() => onFocus(entry.slug)}
                        onMouseLeave={() => onFocus(null)}
                        onFocus={() => onFocus(entry.slug)}
                        onBlur={(event) => {
                          // Moving between this row's own buttons is not leaving the row.
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onFocus(null);
                        }}
                      >
                        <button
                          type="button"
                          data-slug={entry.slug}
                          className={[
                            "disc-row",
                            focused === entry.slug ? "is-focused" : "",
                            selected === entry.slug ? "is-selected" : "",
                            comparing ? "is-comparing" : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          aria-current={selected === entry.slug ? "true" : undefined}
                          aria-label={`${entry.name}: ${money(median)} median${selected === entry.slug ? ", selected" : ""}`}
                          onClick={() => onSelect(entry.slug)}
                        >
                          <span className="disc-row-top">
                            <span className="disc-row-name">{entry.name}</span>
                            <span className="disc-row-median">{money(median)}</span>
                          </span>
                          <span className="disc-row-meta">
                            <span className="disc-row-region">{entry.region ?? "Los Angeles"}</span>
                            <span className="disc-row-sales">
                              {sales == null ? "Sales unavailable" : `${count(sales)} sales`}
                              {median != null ? ` · ${label}` : ""}
                            </span>
                          </span>
                        </button>
                        <span className="disc-row-actions">
                          <button
                            type="button"
                            className={`disc-compare ${comparing ? "is-on" : ""}`}
                            aria-pressed={comparing}
                            aria-label={comparing ? `Remove ${entry.name} from the comparison` : `Compare ${entry.name}`}
                            disabled={!comparing && full}
                            title={
                              !comparing && full
                                ? "Three areas are already in the comparison"
                                : comparing
                                  ? `Remove ${entry.name} from the comparison`
                                  : `Add ${entry.name} to the comparison without moving the map`
                            }
                            onClick={() => onCompareToggle(entry.slug)}
                          >
                            {comparing ? "Comparing" : "Compare"}
                          </button>
                          <button
                            type="button"
                            className="disc-open"
                            onClick={() => onOpen(entry.slug)}
                            aria-label={`Fly into ${entry.name}`}
                            title={`Fly into ${entry.name}`}
                          >
                            Fly in <span aria-hidden="true">→</span>
                          </button>
                        </span>
                        {showMatch && match.criteria.length > 0 && (
                          <div className="fit-summary">
                            {match.hasUnknown ?
                              <span className="fit-gap">Unverified · {match.criteria.filter(c => c.state === "unknown").map(c => c.label).join(", ")}</span>
                              : <span className="fit-good">✓ {match.criteria.length === 1 ? match.criteria[0].label : `All ${match.criteria.length} checks passed`}</span>}
                            <details>
                              <summary>Sales &amp; evidence</summary>
                              {match.criteria.map(c => <div key={c.id} className={`fit-line is-${c.state}`}>
                                <strong>{c.label}</strong><span>{c.evidence}</span>
                              </div>)}
                            </details>
                          </div>
                        )}
                        {entry.market.window && <small className="fit-window">Closed sales · {monthName(entry.market.window.from)} – {monthName(entry.market.window.to)}</small>}
                      </li>
                    );
                  })}
                </ul>
              </Wrapper>
            )})}
          </div>
        )}
      </div>
    </section>
  );
}
