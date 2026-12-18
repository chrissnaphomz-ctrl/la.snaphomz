/**
 * Non-sensitive preferences and saved places, kept in localStorage under a versioned key.
 *
 * What is stored: filters, the last neighborhood, saved area slugs, saved home ids, the sheet
 * state and the renderer preference. What is never stored: precise private destinations, any
 * provider credential, or anything that identifies the reader. A schema version guards against
 * an old shape; a newer version simply resets to defaults rather than guessing.
 */

import { EMPTY_FILTERS, type Filters, type HomeTypeFilter, type LifestyleId, type Renderer, type SheetState } from "../interaction/types";
import { LIFESTYLES as LIFESTYLE_OPTIONS } from "../discovery/lifestyle";

const KEY = "snaphomz.la.prefs";
const VERSION = 1;

export type StoredPrefs = {
  version: number;
  filters: Filters;
  lastSlug: string | null;
  savedAreas: string[];
  savedHomes: string[];
  sheet: SheetState;
  renderer: Renderer;
  /** Ordered comparison ids, so a reload restores the tray. */
  comparisonIds: string[];
};

export const DEFAULT_PREFS: StoredPrefs = {
  version: VERSION,
  filters: EMPTY_FILTERS,
  lastSlug: null,
  savedAreas: [],
  savedHomes: [],
  sheet: "collapsed",
  renderer: "maplibre",
  comparisonIds: [],
};

const HOME_TYPES: HomeTypeFilter[] = ["any", "house", "condo"];
// Derive persistence from the controls themselves so an option cannot work for one session and
// silently disappear after a reload.
const LIFESTYLES = LIFESTYLE_OPTIONS.map((item) => item.id);
const LEGACY_DEFAULT_LIFESTYLES: LifestyleId[][] = [
  ["city-access", "jobs", "shopping", "transit", "parks", "walkable", "dining", "coastal", "quiet", "services"],
  // Older builds sanitized the implicit list through a stale four-item allowlist on reload.
  ["parks", "walkable", "coastal"],
];
const SHEETS: SheetState[] = ["collapsed", "half", "expanded"];

function strings(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 120).slice(0, limit);
}

function sanitizeFilters(value: unknown): Filters {
  if (!value || typeof value !== "object") return EMPTY_FILTERS;
  const raw = value as Partial<Filters>;
  const budget = typeof raw.budgetMax === "number" && Number.isFinite(raw.budgetMax) && raw.budgetMax > 0 ? raw.budgetMax : null;
  const lifestyle = Array.isArray(raw.lifestyle) ? raw.lifestyle.filter((id): id is LifestyleId => LIFESTYLES.includes(id as LifestyleId)) : [];
  const wasImplicitDefault = LEGACY_DEFAULT_LIFESTYLES.some(
    (defaults) => defaults.length === lifestyle.length && defaults.every((id, index) => lifestyle[index] === id),
  );
  return {
    query: typeof raw.query === "string" ? raw.query.slice(0, 80) : "",
    budgetMax: budget,
    homeType: HOME_TYPES.includes(raw.homeType as HomeTypeFilter) ? (raw.homeType as HomeTypeFilter) : "any",
    lifestyle: wasImplicitDefault ? [] : lifestyle,
  };
}

/** Read the stored preferences, falling back to defaults on any parse or shape problem. */
export function loadPrefs(): StoredPrefs {
  try {
    const text = window.localStorage.getItem(KEY);
    if (!text) return DEFAULT_PREFS;
    const parsed = JSON.parse(text) as Partial<StoredPrefs>;
    if (parsed.version !== VERSION) return DEFAULT_PREFS;
    return {
      version: VERSION,
      filters: sanitizeFilters(parsed.filters),
      lastSlug: typeof parsed.lastSlug === "string" ? parsed.lastSlug : null,
      savedAreas: strings(parsed.savedAreas, 40),
      savedHomes: strings(parsed.savedHomes, 200),
      sheet: SHEETS.includes(parsed.sheet as SheetState) ? (parsed.sheet as SheetState) : "collapsed",
      renderer: parsed.renderer === "google3d" ? "google3d" : "maplibre",
      comparisonIds: strings(parsed.comparisonIds, 3),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: StoredPrefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...prefs, version: VERSION }));
  } catch {
    // Private mode or a full quota: preferences are a convenience, never a requirement.
  }
}

/** A clear reset, as the discovery spec requires. */
export function clearPrefs(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * The shareable part of the state: the area and the filters, which are not sensitive. Saved homes
 * and any private destination stay out of the URL.
 */
export type SharedState = { slug: string | null; filters: Filters };

export function toShareParams(state: SharedState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.slug) params.set("area", state.slug);
  if (state.filters.budgetMax != null) params.set("max", String(Math.round(state.filters.budgetMax)));
  if (state.filters.homeType !== "any") params.set("type", state.filters.homeType);
  if (state.filters.lifestyle.length) params.set("life", state.filters.lifestyle.join(","));
  if (state.filters.query.trim()) params.set("q", state.filters.query.trim().slice(0, 80));
  return params;
}

export function fromShareParams(params: URLSearchParams): SharedState {
  const budget = Number(params.get("max"));
  return {
    slug: params.get("area"),
    filters: sanitizeFilters({
      query: params.get("q") ?? "",
      budgetMax: Number.isFinite(budget) && budget > 0 ? budget : null,
      homeType: params.get("type") ?? "any",
      lifestyle: (params.get("life") ?? "").split(",").filter(Boolean),
    }),
  };
}

/** A shareable absolute URL for the current area and filters. */
export function shareUrl(state: SharedState): string {
  const params = toShareParams(state);
  const hash = state.slug ? `#/${state.slug}` : "#/";
  const query = params.toString();
  const base = `${window.location.origin}${window.location.pathname}`;
  return query ? `${base}?${query}${hash}` : `${base}${hash}`;
}
