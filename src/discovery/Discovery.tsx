/**
 * The landing surface: one search box, budget, home type, lifestyle chips, the results list and
 * the two ways in ("Search by ZIP" and "Help me choose").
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
 *   - The sidebar can be collapsed to the map's edge with the toggle on its right edge; on a
 *     phone the bottom sheet is the layout and the toggle is not shown.
 *   - "What matters nearby" shows the first four chips plus any active filter; the rest live in
 *     the "+ More filters" popover so the list stays above the fold.
 *   - "Help me choose" is the prompt popover (`ChooserPopover`), read locally by `chooser.ts`.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { DiscoveryProps } from "../features/contracts";
import type { Filters, HomeTypeFilter } from "../interaction/types";
import { MAX_COMPARISON } from "../interaction/types";
import { rank } from "./rank";
import { LIFESTYLES, toggleLifestyle } from "./lifestyle";
import { ResultsPanel, filtersActive } from "./ResultsPanel";
import { ChooserPopover, CHOOSER_TRIGGER_ID } from "./ChooserPopover";
import { BUDGETS } from "./chooser";
import { Omnibox } from "../search/Omnibox";

import { money } from "../lib/format";
import { city } from "../city";
// The feature's own stylesheet, imported here so the surface carries its look wherever it mounts.
import "./styles.css";

const HOME_TYPES: Array<{ id: HomeTypeFilter; label: string }> = [
  { id: "any", label: "Any type" },
  { id: "house", label: "House" },
  { id: "condo", label: "Condo" },
];

/** The chips shown without opening the popover; the rest are behind "+ More filters". */
const PRIMARY_LIFESTYLES = LIFESTYLES.slice(0, 4);
const MORE_LIFESTYLES = LIFESTYLES.slice(4);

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
  // `collapsed` is the results list's own fold-out toggle; `panelHidden` is the whole sidebar.
  const [collapsed, setCollapsed] = useState(false);
  const [panelHidden, setPanelHidden] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const entries = index?.entries ?? [];
  const matches = useMemo(() => rank(entries, filters), [entries, filters]);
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

  // A phone turns the column into a bottom sheet that has no collapse toggle, so a collapse made
  // on a desktop window must not follow the reader onto the sheet.
  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const sync = () => {
      if (query.matches) setPanelHidden(false);
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  // The "+ More filters" popover closes on Escape (returning focus to its button) or on a press
  // anywhere outside it and its button.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (moreRef.current?.contains(target) || moreBtnRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreBtnRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const set = (patch: Partial<Filters>) => { setCollapsed(false); onFilters({ ...filters, ...patch }); };

  /** The browse path: every filter off, the whole list open, the cursor in the search field. */
  const exploreAll = () => {
    onResetFilters();
    setCollapsed(false);
    setChooserOpen(false);
    setMoreOpen(false);
    searchRef.current?.focus();
  };

  // Top four chips, plus any active chip from the popover so an active filter is never hidden.
  const activeExtras = MORE_LIFESTYLES.filter((item) => filters.lifestyle.includes(item.id));
  const visibleLifestyles = [...PRIMARY_LIFESTYLES, ...activeExtras];

  const loading = index === null && !error;

  return (
    <div className={`disc-root ${compareIds.length > 0 ? "has-tray" : ""} ${panelHidden ? "is-panel-hidden" : ""}`}>
      <div className="disc-dock">
        <button
          type="button"
          className="disc-panel-toggle"
          aria-expanded={!panelHidden}
          aria-controls="disc-panel-body"
          aria-label={panelHidden ? "Show the neighborhoods panel" : "Hide the neighborhoods panel to see the whole map"}
          title={panelHidden ? "Show the neighborhoods panel" : "Hide the panel"}
          onClick={() => setPanelHidden((value) => !value)}
        >
          <span aria-hidden="true">{panelHidden ? "›" : "‹"}</span>
        </button>

        <div className="disc-col" id="disc-panel-body" inert={panelHidden || undefined}>
          <header className="disc-head">
            <Title text={`Where in ${city.name}?`} accent={city.name} />
            <p className="disc-lede">Compare {total || "local"} neighborhoods by median sale price and neighborhood features.</p>

            <Omnibox
              entries={entries}
              query={filters.query}
              homeType={filters.homeType}
              onQuery={(query) => set({ query })}
              onSelect={(slug) => {
                setCollapsed(false);
                onSelect(slug);
              }}
              onAddressPick={onAddressPick}
              inputRef={searchRef}
            />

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

            <div className="disc-lifestyle" role="group" aria-labelledby="disc-priority-label">
              <div className="disc-priority-head">
                <span className="disc-field-label" id="disc-priority-label">What matters nearby</span>
                {filters.lifestyle.length > 0 && <button type="button" onClick={() => set({ lifestyle: [] })}>Clear</button>}
              </div>
              <div className="disc-lifestyle-set">
                {visibleLifestyles.map((item) => {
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
                <button
                  ref={moreBtnRef}
                  type="button"
                  className={`disc-chip disc-chip-more ${moreOpen ? "is-open" : ""}`}
                  aria-expanded={moreOpen}
                  aria-controls="disc-more-filters"
                  onClick={() => {
                    setMoreOpen((value) => !value);
                    setChooserOpen(false);
                  }}
                >
                  + More filters
                </button>
              </div>
              {moreOpen && (
                <div className="disc-more-pop" id="disc-more-filters" ref={moreRef} role="group" aria-label="More nearby priorities">
                  {MORE_LIFESTYLES.map((item) => {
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
              )}
            </div>

            <div className="disc-actions">
              <button type="button" className="disc-btn disc-btn-ghost" onClick={exploreAll}>
                {active || filters.query ? "Clear filters" : "Search by ZIP"}
              </button>
              <button
                type="button"
                id={CHOOSER_TRIGGER_ID}
                className="disc-btn disc-btn-primary"
                aria-expanded={chooserOpen}
                aria-controls="disc-chooser-pop"
                aria-haspopup="dialog"
                onClick={() => {
                  setChooserOpen((value) => !value);
                  setMoreOpen(false);
                }}
              >
                Help me choose
              </button>
              {compareIds.length > 0 && (
                <button type="button" className="disc-btn disc-btn-ghost disc-btn-compare" onClick={onCompareOpen}>
                  Compare {compareIds.length}
                </button>
              )}
              {chooserOpen && (
                <ChooserPopover
                  entries={entries}
                  filters={filters}
                  onFilters={(next) => {
                    setCollapsed(false);
                    onFilters(next);
                  }}
                  onClose={() => setChooserOpen(false)}
                />
              )}
            </div>

            <p className="disc-sr" aria-live="polite">
              {loading
                ? "Loading neighborhoods"
                : error
                  ? "Neighborhoods could not be loaded"
                  : `${verified} match all filters, ${matches.length - verified} other areas`}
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
            {alternatives.map(a => <button key={a.name} onClick={() => set(a.patch)}>{a.name} → {a.count} match all filters</button>)}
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
      </div>

      {compareIds.length >= MAX_COMPARISON && (
        <p className="disc-sr" aria-live="polite">
          The comparison holds three areas. Remove one to add another.
        </p>
      )}
    </div>
  );
}
