/**
 * Travel-time proxy.
 *
 * Two things here, kept strictly apart:
 *
 *   1. `POST /api/route` — real routed durations and distances from the Google Routes API,
 *      called server-side with a server key. Every destination either has a routed figure or a
 *      named failure; nothing is ever filled in with a guess.
 *   2. `estimateFallback()` — a straight-line estimate, exported on its own and *only* ever
 *      labelled an estimate. Its speed constants are named and documented so the UI can say
 *      honestly what the figure is and is not. An estimate must never be shown as a routed
 *      time (05-property/HOMES.md: "Label estimates and timestamps").
 *
 * The reason for the split: a straight-line number quietly presented as a drive time is a
 * fabricated duration. The app may show the estimate — with the word "estimate" on it — when no
 * routing key exists, and must show "not available" for anything it cannot estimate honestly.
 */

import { HttpError } from "./http.ts";
import type { Route } from "./http.ts";
import { distanceM, isValidLat, isValidLon } from "./geo.ts";
import { createCache as createTtlCache, stableKey } from "./mls.ts";

export const TRAVEL_MODES = ["driving", "walking", "transit", "bicycling"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

/** The reference UI bounded this shortlist; so does a per-element billing model. */
export const MAX_DESTINATIONS = 10;
/** Anything further is a different trip, not "nearby". Estimates and routes both refuse it. */
export const MAX_TRIP_METRES = 40_000;

/* ------------------------------------------------------------------ estimate constants */

/**
 * Typical moving speeds, metres per second, used only by `estimateFallback`. They are round
 * planning figures for a dense city, not measurements and not provider output:
 *
 *   driving   26 kph  — a North American urban average including stops; a freeway trip is
 *                       faster, a peak-hour surface trip is slower.
 *   transit   18 kph  — surface rail and frequent buses with waiting time folded in.
 *   bicycling 16 kph  — a casual commuting pace on flat ground.
 *   walking   4.8 kph — 1.33 m/s, a brisk but ordinary walking pace.
 *
 * Every estimate additionally carries a detour factor, because streets do not run in straight
 * lines: `DETOUR_FACTOR` scales straight-line distance up to a plausible travelled distance.
 * The figures are deliberately conservative, and the UI must still call them estimates.
 */
export const SPEED_MPS: Record<TravelMode, number> = {
  driving: 26_000 / 3600,
  transit: 18_000 / 3600,
  bicycling: 16_000 / 3600,
  walking: 4_800 / 3600,
};

/** Street network detour: travelled distance over straight-line distance. */
export const DETOUR_FACTOR: Record<TravelMode, number> = {
  driving: 1.35,
  transit: 1.5,
  bicycling: 1.3,
  walking: 1.25,
};

/* ------------------------------------------------------------------ shapes */

export type LonLat = { lon: number; lat: number };
export type Destination = { id: string; name: string; lon: number; lat: number };

export type Estimate = {
  basis: "estimate";
  mode: TravelMode;
  /** Straight-line distance, metres. */
  straightLineM: number;
  /** Straight-line distance scaled by the mode's detour factor: a plausible travelled distance. */
  assumedDistanceM: number;
  minutes: number;
  /** The constants the figure was built from, so a tooltip can show its working. */
  assumptions: { speedKph: number; detourFactor: number };
  /** The sentence the UI must print beside the figure. */
  caveat: string;
};

export function estimateFallback(origin: LonLat, destination: LonLat, mode: TravelMode): Estimate | null {
  if (!isValidLat(origin.lat) || !isValidLon(origin.lon) || !isValidLat(destination.lat) || !isValidLon(destination.lon)) return null;
  if (!TRAVEL_MODES.includes(mode)) return null;
  const straightLineM = distanceM(origin, destination);
  const assumedDistanceM = straightLineM * DETOUR_FACTOR[mode];
  const minutes = Math.round(assumedDistanceM / SPEED_MPS[mode] / 60);
  return {
    basis: "estimate",
    mode,
    straightLineM: Math.round(straightLineM),
    assumedDistanceM: Math.round(assumedDistanceM),
    minutes: Math.max(minutes, 1),
    assumptions: { speedKph: Math.round(SPEED_MPS[mode] * 3.6), detourFactor: DETOUR_FACTOR[mode] },
    caveat: `Straight-line distance times ${DETOUR_FACTOR[mode]} at ${Math.round(SPEED_MPS[mode] * 3.6)} km/h. Not a routed time.`,
  };
}

export type RoutedDestination = {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** Routed duration in minutes, or null when that destination failed. */
  minutes: number | null;
  /** Routed distance in kilometres, or null. */
  km: number | null;
  /** The encoded polyline Google returned (for drawing), or null. */
  polyline: string | null;
  /** Sample points decoded from the polyline, lon/lat, for a map that cannot decode itself. */
  line: Array<[number, number]> | null;
};

export type RouteFailure = { id: string; reason: string };

export type RouteResponse = {
  ok: true;
  available: true;
  mode: TravelMode;
  provider: "google-routes";
  /** One entry per request destination, in request order, each routed or failed. */
  routes: RoutedDestination[];
  failures: RouteFailure[];
  fetchedAt: string;
  cached: boolean;
};

export type RouteUnavailable = { ok: true; available: false; reason: string };

/* ------------------------------------------------------------------ requests */

export type RouteRequest = { origin: LonLat; destinations: Destination[]; mode: TravelMode };

export function validateRouteBody(body: unknown): RouteRequest {
  const input = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const originRaw = (input.origin ?? {}) as Record<string, unknown>;
  if (!isValidLat(originRaw.lat) || !isValidLon(originRaw.lon)) {
    throw new HttpError(400, "invalid_body", "origin must carry lat in [-90, 90] and lon in [-180, 180]");
  }
  if (!Array.isArray(input.destinations)) throw new HttpError(400, "invalid_body", "destinations must be an array");
  if (input.destinations.length === 0) throw new HttpError(400, "invalid_body", "destinations must not be empty");
  if (input.destinations.length > MAX_DESTINATIONS) {
    throw new HttpError(400, "too_many_destinations", `At most ${MAX_DESTINATIONS} destinations per request; send a bounded shortlist.`, {
      max: MAX_DESTINATIONS,
    });
  }
  const mode = (input.mode ?? "driving") as unknown;
  if (typeof mode !== "string" || !(TRAVEL_MODES as readonly string[]).includes(mode)) {
    throw new HttpError(400, "invalid_body", `mode must be one of ${TRAVEL_MODES.join(", ")}`, { allowed: TRAVEL_MODES });
  }

  const seen = new Set<string>();
  const destinations: Destination[] = [];
  for (let i = 0; i < input.destinations.length; i += 1) {
    const raw = (input.destinations[i] ?? {}) as Record<string, unknown>;
    if (!isValidLat(raw.lat) || !isValidLon(raw.lon)) throw new HttpError(400, "invalid_body", `destinations[${i}] must carry lat and lon`);
    const id = typeof raw.id === "string" && raw.id.trim() !== "" ? raw.id.trim().slice(0, 64) : `d${i}`;
    const name = typeof raw.name === "string" && raw.name.trim() !== "" ? raw.name.trim().slice(0, 120) : id;
    if (seen.has(id)) throw new HttpError(400, "duplicate_destination", `destinations[${i}] repeats id "${id}"`);
    seen.add(id);
    if (distanceM({ lat: originRaw.lat, lon: originRaw.lon }, { lat: raw.lat, lon: raw.lon }) > MAX_TRIP_METRES) {
      throw new HttpError(400, "destination_too_far", `destinations[${i}] is further than ${MAX_TRIP_METRES / 1000} km; this endpoint is for a nearby shortlist`, {
        id,
      });
    }
    destinations.push({ id, name, lon: raw.lon, lat: raw.lat });
  }
  return { origin: { lat: originRaw.lat, lon: originRaw.lon }, destinations, mode: mode as TravelMode };
}

/* ------------------------------------------------------------------ Google Routes */

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const FIELD_MASK = "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline";

const GOOGLE_MODES: Record<TravelMode, string> = {
  driving: "DRIVE",
  walking: "WALK",
  transit: "TRANSIT",
  bicycling: "BICYCLE",
};

/**
 * Decode a Google encoded polyline into lon/lat pairs. The algorithm is the documented one
 * (precision 5); it is written out here rather than pulled in as a dependency because it is a
 * dozen lines and the server takes no packages.
 */
export function decodePolyline(encoded: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    points.push([lon / 1e5, lat / 1e5]);
    if (points.length >= 5_000) break;
  }
  return points;
}

/** "165s" -> 165. Google's duration is a protobuf duration string. */
function durationSeconds(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value.trim());
  if (!match) return null;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) ? seconds : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type Fetched = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs: number;
};

async function fetchRoute(
  origin: LonLat,
  destination: Destination,
  mode: TravelMode,
  key: string,
  io: Fetched,
  signal?: AbortSignal,
): Promise<{ minutes: number; km: number; polyline: string | null; line: Array<[number, number]> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), io.timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const body: Record<string, unknown> = {
    origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lon } } },
    destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lon } } },
    travelMode: GOOGLE_MODES[mode],
    units: "METRIC",
    polylineQuality: "HIGH_QUALITY",
  };
  // Routing preference is only legal for driving; sending it with a walk request is a 400.
  if (mode === "driving") body.routingPreference = "TRAFFIC_AWARE";
  if (mode === "transit") body.departureTime = new Date().toISOString();

  try {
    const response = await io.fetch(ROUTES_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key, "x-goog-fieldmask": FIELD_MASK },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new HttpError(502, "route_upstream_error", `Google Routes API returned ${response.status} for ${destination.name}.`, {
        upstreamStatus: response.status,
      });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new HttpError(502, "route_bad_json", `Google Routes API returned non-JSON for ${destination.name}.`);
    }
    const routes = (parsed as { routes?: unknown }).routes;
    if (!Array.isArray(routes) || routes.length === 0) {
      throw new HttpError(404, "no_route", `No route exists from the origin to ${destination.name}.`);
    }
    const route = routes[0] as Record<string, unknown>;
    const seconds = durationSeconds(route.duration);
    const metres = num(route.distanceMeters);
    if (seconds === null || metres === null) {
      throw new HttpError(502, "route_unexpected_shape", `Google Routes API answered without a duration and distance for ${destination.name}.`);
    }
    const encoded = (route.polyline as Record<string, unknown> | undefined)?.encodedPolyline;
    const polyline = typeof encoded === "string" && encoded !== "" ? encoded : null;
    return {
      minutes: Math.max(1, Math.round(seconds / 60)),
      km: Math.round((metres / 1000) * 10) / 10,
      polyline,
      line: polyline ? decodePolyline(polyline) : null,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if ((error as Error)?.name === "AbortError") throw new HttpError(504, "route_timeout", `Google Routes API did not answer for ${destination.name} within ${io.timeoutMs} ms.`);
    throw new HttpError(502, "route_unreachable", `Could not reach Google Routes API for ${destination.name}: ${(error as Error)?.message ?? "network error"}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/* ------------------------------------------------------------------ service */

export type RouteServiceOptions = {
  googleKey: string | null;
  timeoutMs: number;
  cacheTtlMs: number;
  fetchImpl?: typeof fetch;
};

export type RouteService = {
  routes: Route[];
  route: (body: unknown, signal?: AbortSignal) => Promise<RouteResponse | RouteUnavailable>;
  /** Exposed for the client when no key exists: the client calls its own copy, this is the server's. */
  estimate: typeof estimateFallback;
};

type CacheLike = { get: <T>(key: string) => T | null; set: <T>(key: string, value: T) => void };

export function createRouteService(options: RouteServiceOptions): RouteService {
  const cache: CacheLike = createTtlCache(Math.min(options.cacheTtlMs, 300_000), 120);
  const fetchImpl = options.fetchImpl ?? fetch;
  const unavailable: RouteUnavailable = {
    ok: true,
    available: false,
    reason: "Travel times are not available: GOOGLE_MAPS_API_KEY is unset on this server. The app can show straight-line estimates, labelled as estimates.",
  };

  async function run(body: unknown, signal?: AbortSignal): Promise<RouteResponse | RouteUnavailable> {
    const request = validateRouteBody(body);
    if (!options.googleKey) return unavailable;

    const key = stableKey(request);
    const cached = cache.get<RouteResponse>(key);
    if (cached) return { ...cached, cached: true };

    const routes: RoutedDestination[] = [];
    const failures: RouteFailure[] = [];

    // Sequentially, with a small cap, so one slow destination cannot blow the request timeout
    // for all of them and the provider sees one client: a shortlist is at most ten.
    for (const destination of request.destinations) {
      try {
        const result = await fetchRoute(request.origin, destination, request.mode, options.googleKey, { fetch: fetchImpl, timeoutMs: options.timeoutMs }, signal);
        routes.push({ ...destination, ...result });
      } catch (error) {
        const reason = error instanceof HttpError ? error.message : "The route could not be computed.";
        routes.push({ id: destination.id, name: destination.name, lon: destination.lon, lat: destination.lat, minutes: null, km: null, polyline: null, line: null });
        failures.push({ id: destination.id, reason });
      }
    }

    const response: RouteResponse = {
      ok: true,
      available: true,
      mode: request.mode,
      provider: "google-routes",
      routes,
      failures,
      fetchedAt: new Date().toISOString(),
      cached: false,
    };
    // Only cache a fully successful answer: a partial one should be retried by the next ask.
    if (failures.length === 0) cache.set(key, response);
    return response;
  }

  return {
    estimate: estimateFallback,
    route: run,
    routes: [
      {
        method: "POST",
        path: "/api/route",
        handler: async (context) => run(context.body),
      },
    ],
  };
}
