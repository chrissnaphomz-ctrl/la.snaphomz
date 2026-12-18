/**
 * The landing surface: search, budget, home type, lifestyle chips, the results list and the two
 * ways in ("Search by ZIP" and "Help me choose").
 *
 * Rules this file keeps:
 *   - Typing filters locally, through `rank()`. No request, no model, no camera movement.
 *   - Hover or keyboard focus only calls `onFocus`, which lights the matching dot. Clicking a row
 *     calls `onSelect` and nothing else. Only "Fly in" (and the map's own dots) call `onOpen`.
 *   - "Compare" on a row pins the area without touching the camera or the selection.
 *   - A missing value is never shown as zero: `rank()` keeps unknown criteria separate and the
 *     results list highlights them, with the reason.
 *   - The comparison tray is App's: it is docked once, over every surface, so this file only
 *     offers the way into the full comparison (`onCompareOpen`) and never draws a second dock.
 */

import { useMemo, useRef, useState } from "react";
import type { DiscoveryProps } from "../features/contracts";
import type { Filters, HomeTypeFilter } from "../interaction/types";
import { MAX_COMPARISON } from "../interaction/types";
import { digestFor, matchesQuery, rank } from "./rank";
import { LIFESTYLES, toggleLifestyle } from "./lifestyle";
import { ResultsPanel, filtersActive } from "./ResultsPanel";
import { AddressSearch } from "../search/AddressSearch";

import { money } from "../lib/format";
import { city } from "../city";
// The feature's own stylesheet, imported here so the surface carries its look wherever it mounts.
import "./styles.css";

/** Budget ceilings offered in the filter. They are thresholds, not figures from the data. */
const BUDGETS = [800_000, 1_000_000, 1_250_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000, 4_000_000, 5_000_000];

const HOME_TYPES: Array<{ id: HomeTypeFilter; label: string }> = [
  { id: "any", label: "Any type" },
  { id: "house", label: "House" },
  { id: "condo", label: "Condo" },
];

/** The headline with the city name in the brand's lime, the way the overview sets it. */
function Title({ text, accent }: { text: string; accent: string }) {
  const shown = text;
  const at = shown.indexOf(accent);
  if (at < 0) return <h1 className="disc-title">{shown}</h1>;
  return (
    <h1 className="disc-title">
      {shown.slice(0, at)}
      <em>{shown.slice(at, at + accent.length)}</em>
      {shown.slice(at + accent.length)}
    </h1>
  );
}

/** Skeleton rows while the index loads. Nothing is claimed until the data is here. */
function Shimmer() {
  return (
    <div className="disc-shimmer" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((row) => (
        <div className="disc-shimmer-row" key={row} style={{ ["--i" as string]: row }}>
          <span className="disc-shimmer-bar" />
          <span className="disc-shimmer-bar is-short" />
        </div>
      ))}
    </div>
  );
}

type ChooserProps = {
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onDone: () => void;
  onCancel: () => void;
};

const CHOOSER_STEPS = ["Budget", "Home type", "What matters"] as const;

/**
 * "Help me choose": three optional questions that write the same filters the form above writes,
 * one at a time. Nothing is required and every step can be skipped, so it stays a shortcut and
 * never a gate.
 */
function Chooser({ filters, onFilters, onDone, onCancel }: ChooserProps) {
  const [step, setStep] = useState(0);
  const last = step === CHOOSER_STEPS.length - 1;
  const next = () => (last ? onDone() : setStep(step + 1));

  return (
    <section className="disc-chooser" aria-label="Help me choose">
      <div className="disc-chooser-head">
        <p className="disc-kicker">
          Step {step + 1} of {CHOOSER_STEPS.length} · {CHOOSER_STEPS[step]}
        </p>
        <button type="button" className="disc-icon-btn disc-icon-btn-sm" onClick={onCancel} aria-label="Close the guide">
          ×
        </button>
      </div>

      {step === 0 && (
        <div className="disc-chooser-body" role="group" aria-label="Budget">
          <p className="disc-chooser-q">What is the most you would spend?</p>
          <div className="disc-chooser-options">
            <button
              type="button"
              className={`disc-opt ${filters.budgetMax == null ? "is-on" : ""}`}
              aria-pressed={filters.budgetMax == null}
              onClick={() => onFilters({ ...filters, budgetMax: null })}
            >
              No limit
            </button>
            {BUDGETS.filter((value) => value <= 3_000_000).map((value) => (
              <button
                key={value}
                type="button"
                className={`disc-opt ${filters.budgetMax === value ? "is-on" : ""}`}
                aria-pressed={filters.budgetMax === value}
                onClick={() => onFilters({ ...filters, budgetMax: value })}
              >
                Up to {money(value)}
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="disc-chooser-body" role="group" aria-label="Home type">
          <p className="disc-chooser-q">A house or a condo?</p>
          <div className="disc-chooser-options">
            {HOME_TYPES.map((type) => (
              <button
                key={type.id}
                type="button"
                className={`disc-opt ${filters.homeType === type.id ? "is-on" : ""}`}
                aria-pressed={filters.homeType === type.id}
                onClick={() => onFilters({ ...filters, homeType: type.id })}
              >
                {type.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="disc-chooser-body" role="group" aria-label="What matters">
          <p className="disc-chooser-q">What matters most? Pick any that do.</p>
          <div className="disc-chooser-options">
            {LIFESTYLES.map((item) => {
              const on = filters.lifestyle.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`disc-opt ${on ? "is-on" : ""}`}
                  aria-pressed={on}
                  title={item.hint}
                  onClick={() => onFilters({ ...filters, lifestyle: toggleLifestyle(filters.lifestyle, item.id) })}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="disc-chooser-foot">
        <button type="button" className="disc-btn disc-btn-ghost disc-btn-sm" onClick={() => (step === 0 ? onCancel() : setStep(step - 1))}>
          {step === 0 ? "Cancel" : "Back"}
        </button>
        <button type="button" className="disc-btn disc-btn-ghost disc-btn-sm" onClick={next}>
          Skip
        </button>
        <button type="button" className="disc-btn disc-btn-primary disc-btn-sm" onClick={next}>
          {last ? "Show matches" : "Next"}
        </button>
      </div>
    </section>
  );
}

export function Discovery({
  index,
  error,
  filters,
  onFilters,
  focused,
  onFocus,
  selected,
  onSelect,
  onOpen,
  compareIds,
  onCompareToggle,
  onCompareOpen,
  onResetFilters,
  onAddressPick,
}: DiscoveryProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [chooser, setChooser] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const searchRef = useRef<HTMLInputElement>(null);

  const entries = index?.entries ?? [];
  const matches = useMemo(() => rank(entries, filters), [entries, filters]);
  const suggestions = useMemo(() => {
    const matching = filters.query.trim()
      ? entries.filter((entry) => matchesQuery(entry, filters.query))
      : [...entries].sort((a, b) => (b.market.all?.count ?? 0) - (a.market.all?.count ?? 0));
    return matching.slice(0, 6);
  }, [entries, filters.query]);
  const active = filtersActive(filters);
  const total = entries.length;
  const verified = matches.filter(m => m.confident).length;
  const alternatives = useMemo(() => {
    if (verified || !entries.length) return [];
    const changes: {name: string; patch: Partial<Filters>}[] = [];
    for (const item of LIFESTYLES) {
      if (filters.lifestyle.includes(item.id)) changes.push({name: "Remove “" + item.label + "”", patch: {lifestyle: toggleLifestyle(filters.lifestyle,item.id)}});
    }
    if (filters.homeType !== "any") changes.push({name: "Include all home types", patch: {homeType:"any"}});
    if (filters.budgetMax != null) changes.push({name:"Remove price limit",patch:{budgetMax:null}});
    return changes.map(option => ({...option, count:rank(entries,{...filters,...option.patch}).filter(m=>m.confident).length}))
      .filter(option=>option.count).sort((a,b)=>b.count-a.count).slice(0,2);
  }, [verified,entries,filters]);

  const set = (patch: Partial<Filters>) => { setCollapsed(false); onFilters({ ...filters, ...patch }); };

  const chooseSuggestion = (entry: (typeof entries)[number]) => {
    set({ query: entry.name });
    setSearchOpen(false);
    setActiveSuggestion(-1);
    onSelect(entry.slug);
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setSearchOpen(false);
      setActiveSuggestion(-1);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setSearchOpen(true);
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActiveSuggestion((current) => {
        if (!suggestions.length) return -1;
        if (current < 0) return direction > 0 ? 0 : suggestions.length - 1;
        return (current + direction + suggestions.length) % suggestions.length;
      });
      return;
    }
    if (event.key === "Enter" && searchOpen && activeSuggestion >= 0) {
      event.preventDefault();
      const entry = suggestions[activeSuggestion];
      if (entry) chooseSuggestion(entry);
    }
  };

  /** The browse path: every filter off, the whole list open, the cursor in the search field. */
  const exploreAll = () => {
    onResetFilters();
    setCollapsed(false);
    setChooser(false);
    searchRef.current?.focus();
  };

  const loading = index === null && !error;

  return (
    <div className={`disc-root ${compareIds.length > 0 ? "has-tray" : ""}`}>
      <div className="disc-col">
        <header className="disc-head">
          <Title text={`Where in ${city.name}?`} accent={city.name} />
          <p className="disc-lede">Compare {total || "local"} neighborhoods by median sale price and neighborhood features.</p>

          {onAddressPick && (
            <div className="disc-address">
              <AddressSearch onPick={onAddressPick} />
            </div>
          )}

          <div className="disc-search" role="search">
            <label className="disc-sr" htmlFor="disc-q">
              Search neighborhoods by name, ZIP or region
            </label>
            <span className="disc-search-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18">
                <circle cx="10.8" cy="10.8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="m15.5 15.5 4.2 4.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </span>
            <input
              ref={searchRef}
              id="disc-q"
              className="disc-input"
              type="search"
              value={filters.query}
              placeholder="Neighborhood, ZIP or region"
              autoComplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={searchOpen && suggestions.length > 0}
              aria-controls="disc-search-results"
              aria-activedescendant={activeSuggestion >= 0 ? `disc-suggestion-${activeSuggestion}` : undefined}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
              onKeyDown={onSearchKeyDown}
              onChange={(event) => {
                set({ query: event.target.value });
                setSearchOpen(true);
                setActiveSuggestion(-1);
              }}
            />
            {filters.query && (
              <button type="button" className="disc-search-clear" onClick={() => { set({ query: "" }); setSearchOpen(true); searchRef.current?.focus(); }} aria-label="Clear the search">
                ×
              </button>
            )}
            {searchOpen && suggestions.length > 0 && (
              <div className="disc-suggestions" id="disc-search-results" role="listbox" aria-label="Neighborhood suggestions">
                {suggestions.map((entry, index) => {
                  const median = digestFor(entry, filters.homeType).digest?.medianPrice ?? null;
                  return (
                    <button
                      id={`disc-suggestion-${index}`}
                      key={entry.slug}
                      type="button"
                      role="option"
                      aria-selected={activeSuggestion === index}
                      className={activeSuggestion === index ? "is-active" : ""}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveSuggestion(index)}
                      onClick={() => chooseSuggestion(entry)}
                    >
                      <span className="disc-suggestion-pin" aria-hidden="true">⌖</span>
                      <span className="disc-suggestion-copy">
                        <strong>{entry.name}</strong>
                        <small>{entry.region ?? city.name} · {entry.zips.slice(0, 2).join(", ") || "ZIP unavailable"}</small>
                      </span>
                      <span className="disc-suggestion-price">{median == null ? "—" : money(median)}</span>
                    </button>
                  );
                })}
                <p>Choose an area to highlight it on the map.</p>
              </div>
            )}
          </div>

          <div className="disc-filters">
            <div className="disc-field">
              <label className="disc-field-label" htmlFor="disc-budget">
                Median price limit
              </label>
              <select
                id="disc-budget"
                className="disc-select"
                value={filters.budgetMax ?? ""}
                onChange={(event) => set({ budgetMax: event.target.value === "" ? null : Number(event.target.value) })}
              >
                <option value="">Any budget</option>
                {BUDGETS.map((value) => (
                  <option key={value} value={value}>
                    Up to {money(value)}
                  </option>
                ))}
              </select>
            </div>

            {/* A fieldset's legend is laid out by the fieldset itself, so inside a flex column it
                loses its top half. A labelled group keeps the same semantics and the same label
                position as the "What matters" row below. */}
            <div className="disc-field disc-seg" role="group" aria-labelledby="disc-type-label">
              <span className="disc-field-label" id="disc-type-label">
                Home type
              </span>
              <div className="disc-seg-set">
                {HOME_TYPES.map((type) => (
                  <label key={type.id} className={`disc-seg-opt ${filters.homeType === type.id ? "is-on" : ""}`}>
                    <input
                      type="radio"
                      name="disc-home-type"
                      value={type.id}
                      checked={filters.homeType === type.id}
                      onChange={() => set({ homeType: type.id })}
                    />
                    <span>{type.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {!chooser && <div className="disc-lifestyle" role="group" aria-labelledby="disc-priority-label">
            <div className="disc-priority-head">
              <span className="disc-field-label" id="disc-priority-label">What matters nearby</span>
              {filters.lifestyle.length > 0 && <button type="button" onClick={() => set({ lifestyle: [] })}>Clear</button>}
            </div>
            <div className="disc-lifestyle-set">
              {LIFESTYLES.map((item) => {
                const on = filters.lifestyle.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`disc-chip ${on ? "is-on" : ""}`}
                    aria-pressed={on}
                    title={item.hint}
                    onClick={() => set({ lifestyle: toggleLifestyle(filters.lifestyle, item.id) })}
                  >
                    <span aria-hidden="true" className="disc-chip-check">✓</span>
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>}
          <div className="disc-actions">
            <button type="button" className="disc-btn disc-btn-ghost" onClick={exploreAll}>
              {active || filters.query ? "Clear filters" : "Search by ZIP"}
            </button>
            <button
              type="button"
              className="disc-btn disc-btn-primary"
              aria-expanded={chooser}
              onClick={() => setChooser((value) => !value)}
            >
              Help me choose
            </button>
            {compareIds.length > 0 && (
              <button type="button" className="disc-btn disc-btn-ghost disc-btn-compare" onClick={onCompareOpen}>
                Compare {compareIds.length}
              </button>
            )}
          </div>

          {chooser && (
            <Chooser
              filters={filters}
              onFilters={onFilters}
              onDone={() => {
                setChooser(false);
                setCollapsed(false);
              }}
              onCancel={() => setChooser(false)}
            />
          )}

          <p className="disc-sr" aria-live="polite">
            {loading
              ? "Loading neighborhoods"
              : error
                ? "Neighborhoods could not be loaded"
                : `${verified} verified, ${matches.length-verified} incomplete`}
          </p>
        </header>

        {loading && <Shimmer />}

        {error && (
          <div className="disc-state disc-state-error" role="alert">
            <p className="disc-kicker">Neighborhoods unavailable</p>
            <p className="disc-state-text">{error}</p>
            <button type="button" className="disc-btn disc-btn-ghost disc-btn-sm" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        )}

        {alternatives.length > 0 && <div className="fit-recovery">
          <strong>Try one change</strong>
          {alternatives.map(a => <button key={a.name} onClick={() => set(a.patch)}>{a.name} → {a.count} verified</button>)}
        </div>}
        {!loading && !error && matches.length === 0 && (
          <div className="disc-state">
            <p className="disc-kicker">No matches</p>
            <p className="disc-state-text">
              {filters.query.trim() ? (
                <>
                  Nothing in the data matches “{filters.query.trim()}”
                  {active ? " with these filters" : ""}. Check the spelling, or clear the filters to see every area.
                </>
              ) : (
                <>No area meets every filter with the data we have. Loosen the budget or drop a filter.</>
              )}
            </p>
            <button type="button" className="disc-btn disc-btn-primary disc-btn-sm" onClick={onResetFilters}>
              Clear filters
            </button>
          </div>
        )}

        {!loading && !error && matches.length > 0 && (
          <ResultsPanel
            entries={matches}
            filters={filters}
            focused={focused}
            selected={selected}
            onFocus={onFocus}
            onSelect={onSelect}
            compareIds={compareIds}
            onCompareToggle={onCompareToggle}
            onOpen={onOpen}
            collapsed={collapsed}
            onToggle={() => setCollapsed((value) => !value)}
          />
        )}
      </div>

      {compareIds.length >= MAX_COMPARISON && (
        <p className="disc-sr" aria-live="polite">
          The comparison holds three areas. Remove one to add another.
        </p>
      )}
    </div>
  );
}
