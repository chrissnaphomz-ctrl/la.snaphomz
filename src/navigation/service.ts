import {validPath} from "./roads";
/**
 * The client's only door to travel times and fresh nearby places.
 *
 * Three providers, tried in an order that spends nothing it does not have to:
 *
 *   1. The optional server (`VITE_PROPERTY_API` → `/api/route`). Its Google key lives on the
 *      server, so nothing secret reaches the browser.
 *   2. A browser Google key (`VITE_GOOGLE_MAPS_KEY`), for the same figures without a server.
 *   3. Nothing at all: `{ available: false, reason }`.
 *
 * Nothing in this module throws. Callers get a typed result and decide how to say it. The one
 * figure the app can always offer is a straight-line *estimate*, and it is returned as such —
 * `basis: "estimate"` — never dressed up as a routed time. HOMES.md is explicit that a radius
 * circle is not a travel-time boundary and that estimates must be labelled.
 *
 * Requests are only ever made for a committed action (a chosen destination, an opened panel),
 * never on map movement, and every request is cached by a stable key and bounded by a timeout.
 */

import { distanceM } from "../lib/geo";
import { GOOGLE_MAPS_KEY, PROPERTY_API, googleAvailable, propertyApiAvailable } from "../lib/config";
import type { RouteSummary, RouteTarget } from "../features/contracts";

export type TravelMode = RouteSummary["mode"];

/** The modes, in the order the panel offers them. */
export const TRAVEL_MODES: Array<{ id: TravelMode; label: string }> = [
  { id: "driving", label: "Drive" },
  { id: "walking", label: "Walk" },
  { id: "transit", label: "Transit" },
  { id: "bicycling", label: "Bike" },
];

/** Where a figure came from, so the UI can say it precisely. */
export type FigureSource = "server" | "google-browser" | "estimate";

export type Unavailable = { available: false; reason: string };

export type NearbyPlace = {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lon: number;
  /** The provider's primary type, e.g. "grocery_store"; null when it did not say. */
  type: string | null;
};

export type NearbyResult = { available: true; places: NearbyPlace[]; source: FigureSource } | Unavailable;

export type MatrixEntry = {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** Routed minutes, or null when this destination failed. */
  minutes: number | null;
  km: number | null;
  /** Why this one failed, when it did. */
  reason: string | null;
};

export type MatrixResult =
  | { available: true; entries: MatrixEntry[]; source: FigureSource; fetchedAt: string }
  | Unavailable;

export type RouteResult = { available: true; route: RouteSummary } | Unavailable;

const SERVER_TIMEOUT_MS = 9_000;
const GOOGLE_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 120_000;
const CACHE_MAX = 80;

/* ------------------------------------------------------------------ cache */

type CacheEntry = { value: unknown; storedAt: number };

const cache = new Map<string, CacheEntry>();

function cached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function remember<T>(key: string, value: T): T {
  if (cache.size >= CACHE_MAX && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, storedAt: Date.now() });
  return value;
}

/** Same request, same key: rounded coordinates so a pixel of jitter does not miss the cache. */
function keyOf(parts: unknown): string {
  return JSON.stringify(parts, (_key, value) => (typeof value === "number" ? Math.round(value * 1e5) / 1e5 : value));
}

export function clearCaches(): void {
  cache.clear();
}

/* ------------------------------------------------------------------ estimates */

/**
 * Typical speeds, metres per second, for `estimateRoute` only. These are round planning figures
 * for a dense city, not measurements: driving 26 km/h (urban average with stops), transit
 * 18 km/h (surface rail and frequent buses, waiting folded in), bicycling 16 km/h, walking
 * 4.8 km/h. `DETOUR` scales straight-line distance up to a plausible travelled distance, because
 * streets do not run in straight lines. The server's `estimateFallback` names the same
 * constants; the two must stay in step, and both figure is always labelled an estimate.
 */
const SPEED_MPS: Record<TravelMode, number> = {
  driving: 26_000 / 3600,
  transit: 18_000 / 3600,
  bicycling: 16_000 / 3600,
  walking: 4_800 / 3600,
};

const DETOUR: Record<TravelMode, number> = { driving: 1.35, transit: 1.5, bicycling: 1.3, walking: 1.25 };

export function estimateMinutes(origin: { lon: number; lat: number }, target: { lon: number; lat: number }, mode: TravelMode): number {
  const straight = distanceM([origin.lon, origin.lat], [target.lon, target.lat]);
  return Math.max(1, Math.round((straight * DETOUR[mode]) / SPEED_MPS[mode] / 60));
}

/**
 * A straight-line estimate as a RouteSummary: two points, `basis: "estimate"`, and a label that
 * says so. The panel prints this when no provider answers; the overlay draws it dashed.
 */
export function estimateRoute(origin: { lon: number; lat: number; label: string }, target: RouteTarget, mode: TravelMode): RouteSummary {
  const straight = distanceM([origin.lon, origin.lat], [target.lon, target.lat]);
  return {
    mode,
    minutes: estimateMinutes(origin, target, mode),
    km: Math.round((straight * DETOUR[mode]) / 100) / 10,
    basis: "estimate",
    label: `${target.name} · straight-line estimate`,
    updatedAt: null,
    line: [
      [origin.lon, origin.lat],
      [target.lon, target.lat],
    ],
  };
}

/* ------------------------------------------------------------------ server */

type ServerRouteResponse = {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  mode?: TravelMode;
  routes?: Array<{ id: string; name: string; lon: number; lat: number; minutes: number | null; km: number | null; line?: Array<[number, number]> | null }>;
  failures?: Array<{ id: string; reason: string }>;
  fetchedAt?: string;
};

async function postServer<T>(path: string, body: unknown): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  if (!propertyApiAvailable) return { ok: false, reason: "No property API is configured." };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS);
  try {
    const response = await fetch(`${PROPERTY_API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      // The server's error bodies carry a readable message; a proxy error may not.
      const text = await response.text().catch(() => "");
      let message = "";
      try {
        const parsed = JSON.parse(text) as { message?: string; error?: string };
        message = parsed.message ?? parsed.error ?? "";
      } catch {
        message = "";
      }
      return { ok: false, reason: message || `The property server answered ${response.status}.` };
    }
    return { ok: true, value: (await response.json()) as T };
  } catch (error) {
    const aborted = (error as Error)?.name === "AbortError";
    return { ok: false, reason: aborted ? "The property server did not answer in time." : "The property server could not be reached." };
  } finally {
    window.clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ Google, in the browser */

/**
 * The slice of the Maps JS API this module uses, typed here rather than declared globally so the
 * shapes are visible next to the code that depends on them. `importLibrary` is the only entry
 * point; the classes below come out of the "routes" and "places" libraries.
 */
type LatLngLiteral = { lat: number; lng: number };

type GoogleRoutesClasses = {
  RouteMatrix: { computeRouteMatrix: (request: Record<string, unknown>) => Promise<{ matrix: { rows: Array<{ items: Array<Record<string, unknown>> }> } }> };
  Route: { computeRoutes: (request: Record<string, unknown>) => Promise<{ routes: Array<Record<string, unknown>> }> };
};

type GooglePlacesClasses = {
  Place: {
    searchNearby: (request: Record<string, unknown>) => Promise<{ places: Array<Record<string, unknown>> }>;
    searchByText: (request: Record<string, unknown>) => Promise<{ places: Array<Record<string, unknown>> }>;
  };
};

type GoogleMaps = { importLibrary: (name: string) => Promise<Record<string, unknown>> };

const GOOGLE_MODES: Record<TravelMode, string> = {
  driving: "DRIVING",
  walking: "WALKING",
  transit: "TRANSIT",
  bicycling: "BICYCLING",
};

let loader: Promise<GoogleMaps | null> | null = null;

/**
 * Get `window.google.maps`, loading the script only if the app has not already. Explore.tsx
 * loads it for the 3D look-around with its own callback; if that tag is already in the document
 * this waits for the object instead of adding a second one, because Google's API refuses to
 * initialise twice.
 */
export function googleMaps(): Promise<GoogleMaps | null> {
  if (!googleAvailable) return Promise.resolve(null);
  const existing = (window as unknown as { google?: { maps?: GoogleMaps } }).google?.maps;
  if (existing?.importLibrary) return Promise.resolve(existing);
  if (loader) return loader;

  loader = new Promise<GoogleMaps | null>((resolve) => {
    const ready = () => {
      const maps = (window as unknown as { google?: { maps?: GoogleMaps } }).google?.maps;
      if (maps?.importLibrary) resolve(maps);
      else resolve(null);
    };
    const present = document.querySelector('script[src*="maps.googleapis.com/maps/api/js"]');
    if (present) {
      // Another part of the app owns the tag. Poll briefly rather than racing it.
      let attempts = 0;
      const poll = window.setInterval(() => {
        attempts += 1;
        const maps = (window as unknown as { google?: { maps?: GoogleMaps } }).google?.maps;
        if (maps?.importLibrary) {
          window.clearInterval(poll);
          resolve(maps);
        } else if (attempts > 100) {
          window.clearInterval(poll);
          resolve(null);
        }
      }, 100);
      return;
    }
    const callback = "__snaphomzNavReady";
    (window as unknown as Record<string, unknown>)[callback] = () => {
      ready();
    };
    const params = new URLSearchParams({ key: GOOGLE_MAPS_KEY, v: "weekly", libraries: "routes,places", loading: "async", callback });
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    window.setTimeout(()=>resolve(null),12000);
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  loader.then((maps) => {
    if (!maps) loader = null;
  });
  return loader;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => {
      window.setTimeout(() => resolve(null), ms);
    }),
  ]);
}

async function googleRoutes(): Promise<GoogleRoutesClasses | null> {
  const maps = await googleMaps();
  if (!maps) return null;
  try {
    const lib = (await maps.importLibrary("routes")) as unknown as GoogleRoutesClasses;
    return lib?.RouteMatrix && lib?.Route ? lib : null;
  } catch {
    return null;
  }
}

async function googlePlaces(): Promise<GooglePlacesClasses | null> {
  const maps = await googleMaps();
  if (!maps) return null;
  try {
    const lib = (await maps.importLibrary("places")) as unknown as GooglePlacesClasses;
    return lib?.Place ? lib : null;
  } catch {
    return null;
  }
}

function latLng(target: { lat: number; lon: number }): LatLngLiteral {
  return { lat: target.lat, lng: target.lon };
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Normalize the two LatLng shapes returned by Maps JS into the app's plain place records. */
function normalizePlaces(rows: Array<Record<string, unknown>>): NearbyPlace[] {
  const places: NearbyPlace[] = [];
  for (const raw of rows) {
    const location = raw.location as { lat?: unknown; lng?: unknown } | undefined;
    const rawLat = typeof location?.lat === "function" ? (location.lat as () => unknown)() : location?.lat;
    const rawLon = typeof location?.lng === "function" ? (location.lng as () => unknown)() : location?.lng;
    const lat = num(rawLat);
    const lon = num(rawLon);
    const id = typeof raw.id === "string" ? raw.id : "";
    const name = typeof raw.displayName === "string" ? raw.displayName : "";
    if (lat === null || lon === null || id === "" || name === "") continue;
    places.push({
      id,
      name,
      address: typeof raw.formattedAddress === "string" ? raw.formattedAddress : null,
      lat,
      lon,
      type: typeof raw.primaryType === "string" ? raw.primaryType : null,
    });
  }
  return places;
}

/* ------------------------------------------------------------------ public API */

/** Why a provider is not there, in one sentence the panel can print. */
export function providerNote(): string {
  if (propertyApiAvailable) return "Travel times come from the property server.";
  if (googleAvailable) return "Travel times come from Google Maps in this browser.";
  return "Travel times are not available: no property server and no Google Maps key. Distances and times shown are straight-line estimates.";
}

/**
 * Fresh places around a point.
 *
 * The dataset's own POIs are always the first list and need no call at all; this is only for
 * the "search for more" path, and it uses the browser Places library. There is deliberately no
 * server path: the server owns the two paid keys and places search is billed to the browser key.
 */
export async function searchNearby(
  query: { category: string; radiusM?: number; max?: number },
  origin: { lon: number; lat: number },
): Promise<NearbyResult> {
  if (!googleAvailable) {
    return { available: false, reason: "Searching for more places needs a Google Maps key in this build; the places already in the dataset still work." };
  }
  const key = keyOf({ kind: "nearby", query, origin });
  const hit = cached<NearbyResult>(key);
  if (hit) return hit;

  const lib = await googlePlaces();
  if (!lib) return { available: false, reason: "Google Places could not be loaded in this browser." };

  const types = PLACE_TYPES[query.category];
  if (!types) return { available: false, reason: `No Places category is mapped for "${query.category}".` };

  const request: Record<string, unknown> = {
    fields: ["displayName", "location", "formattedAddress", "id", "primaryType"],
    locationRestriction: { center: latLng(origin), radius: Math.min(Math.max(query.radiusM ?? 1200, 50), 5000) },
    includedPrimaryTypes: types,
    maxResultCount: Math.min(Math.max(query.max ?? 12, 1), 20),
    rankPreference: "DISTANCE",
  };
  const result = await withTimeout(lib.Place.searchNearby(request), GOOGLE_TIMEOUT_MS);
  if (!result) return { available: false, reason: "Google Places did not answer in time." };

  const places = normalizePlaces(result.places ?? []);
  return remember(key, { available: true as const, places, source: "google-browser" as const });
}

/** Find a named place or address, biased around the selected home but not restricted to its block. */
export async function searchPlaces(textQuery: string, origin: { lon: number; lat: number }, max = 12): Promise<NearbyResult> {
  const query = textQuery.replace(/\s+/g, " ").trim();
  if (query.length < 2) return { available: true, places: [], source: "google-browser" };
  if (!googleAvailable) return { available: false, reason: "Destination search needs a Google Maps key in this build." };
  const key = keyOf({ kind: "place-text", query: query.toLowerCase(), origin, max });
  const hit = cached<NearbyResult>(key);
  if (hit) return hit;
  const lib = await googlePlaces();
  if (!lib?.Place.searchByText) return { available: false, reason: "Google destination search could not be loaded." };
  const result = await withTimeout(lib.Place.searchByText({
    textQuery: query,
    fields: ["displayName", "location", "formattedAddress", "id", "primaryType"],
    locationBias: { center: latLng(origin), radius: 50_000 },
    maxResultCount: Math.min(Math.max(max, 1), 20),
  }), GOOGLE_TIMEOUT_MS);
  if (!result) return { available: false, reason: "Google destination search did not answer in time." };
  return remember(key, { available: true as const, places: normalizePlaces(result.places ?? []), source: "google-browser" as const });
}

/**
 * The Places types each nearby category maps to. The panel's categories are the app's own words;
 * these are the provider's vocabulary, and the mapping is explicit so nobody has to guess what
 * "grocery" means to Google.
 */
const PLACE_TYPES: Record<string, string[]> = {
  grocery: ["grocery_store", "supermarket"],
  cafe: ["cafe", "coffee_shop"],
  restaurant: ["restaurant"],
  park: ["park", "city_park"],
  beach: ["beach"],
  rail: ["light_rail_station", "subway_station", "train_station", "transit_station"],
  school: ["school", "primary_school", "secondary_school"],
};

/**
 * Travel times for a shortlist (the panel's Nearby list). The server is asked first because its
 * key is the one meant for this; the browser key is the fallback.
 */
export async function routeMatrix(
  origin: { lon: number; lat: number },
  destinations: RouteTarget[],
  mode: TravelMode,
): Promise<MatrixResult> {
  if (destinations.length === 0) return { available: false, reason: "There is nowhere to route to yet." };
  const shortlist = destinations.slice(0, 10);
  const key = keyOf({ kind: "matrix", mode, origin, ids: shortlist.map((destination) => destination.id) });
  const hit = cached<MatrixResult>(key);
  if (hit) return hit;

  if (propertyApiAvailable) {
    const answered = await postServer<ServerRouteResponse>("/api/route", {
      origin: { lat: origin.lat, lon: origin.lon },
      destinations: shortlist.map((destination) => ({ id: destination.id, name: destination.name, lat: destination.lat, lon: destination.lon })),
      mode,
    });
    if (answered.ok && answered.value.available !== false) {
      const payload = answered.value;
      const byId = new Map((payload.routes ?? []).map((route) => [route.id, route]));
      const failures = new Map((payload.failures ?? []).map((failure) => [failure.id, failure.reason]));
      const entries: MatrixEntry[] = shortlist.map((destination) => {
        const route = byId.get(destination.id);
        return {
          id: destination.id,
          name: destination.name,
          lon: destination.lon,
          lat: destination.lat,
          minutes: route?.minutes ?? null,
          km: route?.km ?? null,
          reason: route?.minutes == null ? (failures.get(destination.id) ?? "No route was returned for this place.") : null,
        };
      });
      const result: MatrixResult = { available: true, entries, source: "server", fetchedAt: payload.fetchedAt ?? new Date().toISOString() };
      // A partial answer is returned but not cached: the next ask should get another try.
      return entries.some((entry) => entry.minutes === null) ? result : remember(key, result);
    }
    // The server could not answer; fall through to the browser key rather than give up.
  }

  if (googleAvailable) {
    const lib = await googleRoutes();
    if (lib) {
      const request: Record<string, unknown> = {
        origins: [latLng(origin)],
        destinations: shortlist.map((destination) => latLng(destination)),
        travelMode: GOOGLE_MODES[mode],
        fields: ["distanceMeters", "durationMillis", "condition"],
      };
      const result = await withTimeout(lib.RouteMatrix.computeRouteMatrix(request), GOOGLE_TIMEOUT_MS);
      if (result) {
        const row = result.matrix?.rows?.[0]?.items ?? [];
        const entries: MatrixEntry[] = shortlist.map((destination, index) => {
          const item = row[index] ?? {};
          const milliseconds = num(item.durationMillis);
          const metres = num(item.distanceMeters);
          const condition = typeof item.condition === "string" ? item.condition : "";
          const failed = milliseconds === null || condition === "ROUTE_NOT_FOUND";
          return {
            id: destination.id,
            name: destination.name,
            lon: destination.lon,
            lat: destination.lat,
            minutes: failed ? null : Math.max(1, Math.round((milliseconds as number) / 60_000)),
            km: failed || metres === null ? null : Math.round((metres / 1000) * 10) / 10,
            reason: failed ? "Google found no route to this place in this mode." : null,
          };
        });
        const response: MatrixResult = { available: true, entries, source: "google-browser", fetchedAt: new Date().toISOString() };
        return entries.some((entry) => entry.minutes === null) ? response : remember(key, response);
      }
    }
  }

  return {
    available: false,
    reason: propertyApiAvailable
      ? "The property server did not answer and no browser Google key is configured."
      : googleAvailable
        ? "Google Routes did not answer in this browser."
        : "Travel times are not available in this build. Times shown are straight-line estimates.",
  };
}

/**
 * One route, with the line the map draws. Returns `RouteSummary` so the panel and the overlay
 * read the same object; `basis` says whether the figure is routed or estimated.
 */
export async function computeRoute(
  origin: { lon: number; lat: number; label: string },
  destination: RouteTarget,
  mode: TravelMode,
): Promise<RouteResult> {
  const key = keyOf({ kind: "route", mode, origin, destination: [destination.id,destination.lon,destination.lat] });
  const hit = cached<RouteResult>(key);
  if (hit) return hit;

  if (propertyApiAvailable) {
    const answered = await postServer<ServerRouteResponse>("/api/route", {
      origin: { lat: origin.lat, lon: origin.lon },
      destinations: [{ id: destination.id, name: destination.name, lat: destination.lat, lon: destination.lon }],
      mode,
    });
    if (answered.ok && answered.value.available !== false) {
      const payload = answered.value;
      const route = payload.routes?.[0];
      if (route && route.minutes !== null && validPath(route.line)) {
        const summary: RouteSummary = {
          mode,
          minutes: route.minutes,
          km: route.km,
          basis: "provider",
          label: destination.name,
          updatedAt: payload.fetchedAt ?? new Date().toISOString(),
          provider:"Google", line:route.line,
        };
        return remember(key, { available: true as const, route: summary });
      }
      const failure = payload.failures?.find((item) => item.id === destination.id);
      if (failure) return { available: false, reason: failure.reason };
    }
  }

  if (googleAvailable) {
    const lib = await googleRoutes();
    if (lib) {
      const request: Record<string, unknown> = {
        origin: latLng(origin),
        destination: latLng(destination),
        travelMode: GOOGLE_MODES[mode],
        fields: ["durationMillis", "distanceMeters", "path"],
        polylineQuality: "HIGH_QUALITY",
      };
      const result = await withTimeout(lib.Route.computeRoutes(request), GOOGLE_TIMEOUT_MS);
      const found = result?.routes?.[0];
      if (found) {
        const milliseconds = num(found.durationMillis);
        const metres = num(found.distanceMeters);
        const path = Array.isArray(found.path) ? found.path : [];
        if (milliseconds !== null && metres !== null) {
          const line: Array<[number, number]> = [];
          for (const point of path) {
            const pt=point as {lat:number|(()=>number);lng:number|(()=>number)};
            const lat=num(typeof pt.lat==="function"?pt.lat():pt.lat);
            const lon=num(typeof pt.lng==="function"?pt.lng():pt.lng);
            if (lat !== null && lon !== null) line.push([lon, lat]);
          }
          if(!validPath(line))return {available:false,reason:"No route geometry returned."};
          const summary: RouteSummary = {
            mode,
            minutes: Math.max(1, Math.round(milliseconds / 60_000)),
            km: Math.round((metres / 1000) * 10) / 10,
            basis: "provider",
            label: destination.name,
            updatedAt: new Date().toISOString(),
            provider:"Google", line:line,
          };
          return remember(key, { available: true as const, route: summary });
        }
      }
    }
  }

  return {
    available: false,
    reason: propertyApiAvailable || googleAvailable
      ? "No route geometry returned."
      : "Google routing is unavailable.",
  };
}
