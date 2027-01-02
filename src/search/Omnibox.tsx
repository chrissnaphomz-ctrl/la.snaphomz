/**
 * The landing panel's one search box: neighborhoods, regions, ZIP codes and street addresses in a
 * single input with grouped suggestions.
 *
 * Rules this file keeps:
 *   - Neighborhood, region and ZIP suggestions come from the local index only. No request.
 *   - Street addresses come from the MLS address search, and only when the caller gives
 *     `onAddressPick`: without a way to open a home, the addresses group is not offered at all.
 *     A street address carries a house number, so the lookup only runs once the text has a digit
 *     and is not just a 5-digit ZIP; typing "west" never fires an MLS request. When the search
 *     reports it is unavailable (no key, no server), the group says so in the server's own words
 *     instead of quietly showing nothing.
 *   - Typing filters the list through `onQuery`, exactly as the old neighborhood box did. Only
 *     choosing a neighborhood also selects it (`onSelect`); choosing an address calls
 *     `onAddressPick`, and nothing else here moves the camera.
 *   - One flat keyboard path runs through every group: arrows move, Enter chooses, Escape closes.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, RefObject } from "react";
import type { DiscoveryEntry } from "../discovery/types";
import type { HomeTypeFilter } from "../interaction/types";
import { digestFor } from "../discovery/rank";
import { money } from "../lib/format";
import { city } from "../city";
import { canOpenCandidate, searchAddress, type MlsCandidate } from "./client";

export type OmniboxProps = {
  entries: DiscoveryEntry[];
  query: string;
  homeType: HomeTypeFilter;
  onQuery: (query: string) => void;
  onSelect: (slug: string) => void;
  onAddressPick?: (candidate: MlsCandidate) => void;
  inputRef: RefObject<HTMLInputElement | null>;
};

export type SuggestionOption =
  | { id: string; kind: "neighborhood"; entry: DiscoveryEntry }
  | { id: string; kind: "region"; region: string; count: number }
  | { id: string; kind: "zip"; zip: string; names: string[] }
  | { id: string; kind: "address"; candidate: MlsCandidate; enabled: boolean };

export type SuggestionGroups = {
  neighborhoods: DiscoveryEntry[];
  regions: Array<{ name: string; count: number }>;
  zips: Array<{ zip: string; names: string[] }>;
  /** How many ZIP codes match in all, so the list can say how many it left out. */
  zipTotal: number;
};

export type AddressState = "idle" | "loading" | "ready" | "error";

const NEIGHBORHOOD_LIMIT = 5;
const REGION_LIMIT = 5;
const ZIP_LIMIT = 5;

const salesOf = (entry: DiscoveryEntry): number => entry.market.all?.count ?? 0;

/** Whether the typed text could be a street address (4+ characters, a digit, not only a ZIP). */
export function wantsAddressLookup(query: string): boolean {
  const clean = query.trim();
  return clean.length >= 4 && /\d/.test(clean) && !/^\d{5}$/.test(clean);
}

function wordsOf(text: string): string[] {
  return text.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * What the index itself can suggest for the typed text. Pure and local: the same index and query
 * always give the same groups.
 *   - Neighborhoods: name matches, busiest first; with nothing typed, the five busiest areas.
 *   - Regions: the index's own region names, matched a word at a time.
 *   - ZIP Codes: only when the query is digits, matched as a prefix ("90" → the 900xx codes).
 */
export function groupSuggestions(entries: DiscoveryEntry[], query: string): SuggestionGroups {
  const wanted = wordsOf(query);

  const matches = wanted.length ? entries.filter((entry) => wanted.every((word) => entry.name.toLowerCase().includes(word))) : [...entries];
  const neighborhoods = [...matches].sort((a, b) => salesOf(b) - salesOf(a) || a.name.localeCompare(b.name)).slice(0, NEIGHBORHOOD_LIMIT);

  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.region) continue;
    totals.set(entry.region, (totals.get(entry.region) ?? 0) + 1);
  }
  const regions = [...totals.entries()]
    .filter(([name]) => wanted.every((word) => name.toLowerCase().includes(word)))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, REGION_LIMIT)
    .map(([name, count]) => ({ name, count }));

  const digits = query.trim();
  let zips: SuggestionGroups["zips"] = [];
  let zipTotal = 0;
  if (/^\d{1,5}$/.test(digits)) {
    const map = new Map<string, string[]>();
    for (const entry of entries) {
      for (const zip of entry.zips) {
        if (!zip.startsWith(digits)) continue;
        const names = map.get(zip) ?? [];
        if (!names.includes(entry.name)) names.push(entry.name);
        map.set(zip, names);
      }
    }
    const all = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    zipTotal = all.length;
    zips = all.slice(0, ZIP_LIMIT).map(([zip, names]) => ({ zip, names }));
  }

  return { neighborhoods, regions, zips, zipTotal };
}

/** Every group flattened into one keyboard order; a disabled address row cannot be chosen, so it is left out. */
export function flattenSuggestions(groups: SuggestionGroups, addresses: MlsCandidate[]): SuggestionOption[] {
  const neighborhood: SuggestionOption[] = groups.neighborhoods.map((entry, index) => ({ id: `disc-opt-n-${index}`, kind: "neighborhood", entry }));
  const region: SuggestionOption[] = groups.regions.map((item, index) => ({ id: `disc-opt-r-${index}`, kind: "region", region: item.name, count: item.count }));
  const zip: SuggestionOption[] = groups.zips.map((item, index) => ({ id: `disc-opt-z-${index}`, kind: "zip", zip: item.zip, names: item.names }));
  const address: SuggestionOption[] = addresses
    .map((candidate, index): SuggestionOption => ({ id: `disc-opt-a-${index}`, kind: "address", candidate, enabled: canOpenCandidate(candidate) }))
    .filter((option) => option.kind === "address" && option.enabled);
  return [...neighborhood, ...region, ...zip, ...address];
}

export type SuggestionListProps = {
  groups: SuggestionGroups;
  addresses: MlsCandidate[];
  /** Whether the 4+ character query has switched the Street Addresses group on. */
  addressesRequested: boolean;
  addressState: AddressState;
  addressMessage: string;
  homeType: HomeTypeFilter;
  /** The id of the option the keyboard is on, or null. */
  activeId: string | null;
  canAddress: boolean;
  onActive: (id: string) => void;
  onChoose: (option: SuggestionOption) => void;
};

/**
 * The grouped list itself. Presentational, so it can be rendered on its own (and in tests) with
 * any set of groups; the input above owns the open state and the keyboard position.
 */
export function SuggestionList({
  groups,
  addresses,
  addressesRequested,
  addressState,
  addressMessage,
  homeType,
  activeId,
  canAddress,
  onActive,
  onChoose,
}: SuggestionListProps) {
  const neighborhoodOptions: SuggestionOption[] = groups.neighborhoods.map((entry, index) => ({ id: `disc-opt-n-${index}`, kind: "neighborhood", entry }));
  const regionOptions: SuggestionOption[] = groups.regions.map((item, index) => ({ id: `disc-opt-r-${index}`, kind: "region", region: item.name, count: item.count }));
  const zipOptions: SuggestionOption[] = groups.zips.map((item, index) => ({ id: `disc-opt-z-${index}`, kind: "zip", zip: item.zip, names: item.names }));
  const addressOptions: SuggestionOption[] = addresses.map((candidate, index) => ({
    id: `disc-opt-a-${index}`,
    kind: "address",
    candidate,
    enabled: canOpenCandidate(candidate),
  }));

  const optionProps = (option: SuggestionOption) => {
    const isActive = option.id === activeId;
    const disabled = option.kind === "address" && !option.enabled;
    return {
      id: option.id,
      type: "button" as const,
      role: "option",
      "aria-selected": isActive,
      disabled,
      className: `disc-suggestion ${isActive ? "is-active" : ""}`,
      onMouseDown: (event: MouseEvent) => event.preventDefault(),
      onMouseEnter: () => {
        if (!disabled) onActive(option.id);
      },
      onClick: () => onChoose(option),
    };
  };

  return (
    <div className="disc-suggestions disc-omni" id="disc-search-results" role="listbox" aria-label="Search suggestions">
      {neighborhoodOptions.length > 0 && (
        <div className="disc-omni-group" role="group" aria-labelledby="disc-omni-neighborhoods">
          <p className="disc-omni-heading" id="disc-omni-neighborhoods" role="presentation">
            Neighborhoods
          </p>
          {neighborhoodOptions.map((option) => {
            if (option.kind !== "neighborhood") return null;
            const entry = option.entry;
            const median = digestFor(entry, homeType).digest?.medianPrice ?? null;
            return (
              <button key={option.id} {...optionProps(option)}>
                <span className="disc-suggestion-pin" aria-hidden="true">⌖</span>
                <span className="disc-suggestion-copy">
                  <strong>{entry.name}</strong>
                  <small>
                    {entry.region ?? city.name} · {entry.zips.slice(0, 2).join(", ") || "ZIP unavailable"}
                  </small>
                </span>
                <span className="disc-suggestion-price">{median == null ? "—" : money(median)}</span>
              </button>
            );
          })}
        </div>
      )}

      {regionOptions.length > 0 && (
        <div className="disc-omni-group" role="group" aria-labelledby="disc-omni-regions">
          <p className="disc-omni-heading" id="disc-omni-regions" role="presentation">
            Regions
          </p>
          {regionOptions.map((option) => {
            if (option.kind !== "region") return null;
            return (
              <button key={option.id} {...optionProps(option)}>
                <span className="disc-suggestion-pin" aria-hidden="true">◈</span>
                <span className="disc-suggestion-copy">
                  <strong>{option.region}</strong>
                  <small>
                    Region · {option.count} {option.count === 1 ? "area" : "areas"}
                  </small>
                </span>
                <span className="disc-suggestion-arrow" aria-hidden="true">›</span>
              </button>
            );
          })}
        </div>
      )}

      {zipOptions.length > 0 && (
        <div className="disc-omni-group" role="group" aria-labelledby="disc-omni-zips">
          <p className="disc-omni-heading" id="disc-omni-zips" role="presentation">
            ZIP Codes
          </p>
          {zipOptions.map((option) => {
            if (option.kind !== "zip") return null;
            return (
              <button key={option.id} {...optionProps(option)}>
                <span className="disc-suggestion-pin" aria-hidden="true">#</span>
                <span className="disc-suggestion-copy">
                  <strong>{option.zip}</strong>
                  <small>{option.names.join(", ")}</small>
                </span>
                <span className="disc-suggestion-arrow" aria-hidden="true">›</span>
              </button>
            );
          })}
          {groups.zipTotal > zipOptions.length && (
            <p className="disc-omni-note">{groups.zipTotal - zipOptions.length} more ZIP codes — keep typing.</p>
          )}
        </div>
      )}

      {addressesRequested && (
        <div className="disc-omni-group" role="group" aria-labelledby="disc-omni-addresses">
          <p className="disc-omni-heading" id="disc-omni-addresses" role="presentation">
            Street Addresses
          </p>
          {addressState === "error" ? (
            <p className="disc-omni-note is-error" role="status">
              {addressMessage}
            </p>
          ) : addressState === "ready" && addressOptions.length === 0 ? (
            <p className="disc-omni-note" role="status">
              {addressMessage || "No MLS records matched that address."}
            </p>
          ) : addressState !== "ready" ? (
            <p className="disc-omni-note" role="status">
              Searching MLS addresses…
            </p>
          ) : (
            addressOptions.map((option) => {
              if (option.kind !== "address") return null;
              const item = option.candidate;
              const address = item.addressSuppressed ? "Address withheld by MLS" : item.address.full || "Address unavailable";
              const facts = [item.beds == null ? "" : `${item.beds} bd`, item.sqft == null ? "" : `${item.sqft.toLocaleString()} sqft`].filter(Boolean).join(" · ");
              return (
                <button key={option.id} {...optionProps(option)}>
                  <span className="disc-suggestion-pin" aria-hidden="true">⌂</span>
                  <span className="disc-suggestion-copy">
                    <strong>{address}</strong>
                    <small>
                      {item.statusLabel ?? item.status}
                      {item.mlsNumber ? ` · MLS ${item.mlsNumber}` : ""}
                      {!option.enabled ? " · map point unavailable" : ""}
                    </small>
                  </span>
                  <span className="disc-suggestion-price">
                    {item.price === null ? "Price unavailable" : money(item.price)}
                    {facts && <small>{facts}</small>}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      <p className="disc-omni-foot">{canAddress ? "Choose an area to filter the list, or an address to open it on the map." : "Choose an area to filter the list."}</p>
    </div>
  );
}

export function Omnibox({ entries, query, homeType, onQuery, onSelect, onAddressPick, inputRef }: OmniboxProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [addresses, setAddresses] = useState<MlsCandidate[]>([]);
  const [addressState, setAddressState] = useState<AddressState>("idle");
  const [addressMessage, setAddressMessage] = useState("");
  const request = useRef<AbortController | null>(null);

  const groups = useMemo(() => groupSuggestions(entries, query), [entries, query]);
  const flat = useMemo(() => flattenSuggestions(groups, addresses), [groups, addresses]);

  // Street addresses: debounced MLS lookup, 4+ characters, only with a way to open the result.
  useEffect(() => {
    if (!onAddressPick) return;
    request.current?.abort();
    const clean = query.trim();
    if (!wantsAddressLookup(clean)) {
      setAddresses([]);
      setAddressState("idle");
      setAddressMessage("");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setAddresses([]);
    setAddressState("loading");
    setAddressMessage("");
    const timer = window.setTimeout(() => {
      void searchAddress(clean, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          if (result.status === "unavailable") {
            setAddresses([]);
            setAddressState("error");
            setAddressMessage(result.reason);
            return;
          }
          setAddresses(result.candidates);
          setAddressState("ready");
          setAddressMessage(result.candidates.length ? "" : "No MLS records matched that address.");
        })
        .catch(() => undefined);
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, onAddressPick]);

  const addressesRequested = Boolean(onAddressPick) && wantsAddressLookup(query);
  const hasGroups = groups.neighborhoods.length > 0 || groups.regions.length > 0 || groups.zips.length > 0;
  const showList = open && (hasGroups || addressesRequested);
  const current = active >= 0 && active < flat.length ? flat[active] : null;

  const choose = (option: SuggestionOption) => {
    if (option.kind === "neighborhood") {
      onQuery(option.entry.name);
      onSelect(option.entry.slug);
    } else if (option.kind === "region") {
      onQuery(option.region);
    } else if (option.kind === "zip") {
      onQuery(option.zip);
    } else if (option.enabled) {
      onAddressPick?.(option.candidate);
    }
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      // Prevent the search input's native Escape-to-clear: clearing would fire onChange and
      // reopen the list at once. The clear button is the way to empty the box.
      event.preventDefault();
      setOpen(false);
      setActive(-1);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive((position) => {
        if (!flat.length) return -1;
        if (position < 0 || position >= flat.length) return direction > 0 ? 0 : flat.length - 1;
        return (position + direction + flat.length) % flat.length;
      });
      return;
    }
    if (event.key === "Enter" && showList && current) {
      event.preventDefault();
      choose(current);
    }
  };

  return (
    <div className="disc-search" role="search">
      <label className="disc-sr" htmlFor="disc-q">
        Search neighborhood, ZIP, or street address
      </label>
      <span className="disc-search-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18">
          <circle cx="10.8" cy="10.8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m15.5 15.5 4.2 4.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
      <input
        ref={inputRef}
        id="disc-q"
        className="disc-input"
        type="search"
        value={query}
        placeholder="Search neighborhood, ZIP, or street address..."
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls="disc-search-results"
        aria-activedescendant={showList && current ? current.id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          onQuery(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
      />
      {query && (
        <button
          type="button"
          className="disc-search-clear"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onQuery("");
            setOpen(true);
            setActive(-1);
            inputRef.current?.focus();
          }}
          aria-label="Clear the search"
        >
          ×
        </button>
      )}
      {showList && (
        <SuggestionList
          groups={groups}
          addresses={addresses}
          addressesRequested={addressesRequested}
          addressState={addressState}
          addressMessage={addressMessage}
          homeType={homeType}
          activeId={current?.id ?? null}
          canAddress={Boolean(onAddressPick)}
          onActive={(id) => setActive(flat.findIndex((option) => option.id === id))}
          onChoose={choose}
        />
      )}
    </div>
  );
}
