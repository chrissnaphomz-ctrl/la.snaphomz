/**
 * Geography helpers with one strict rule: a neighbourhood boundary is only a neighbourhood
 * boundary when somebody published a polygon for it.
 *
 * What the LA dataset actually holds (checked against cities/la/data/*.json):
 *
 *   - every area file has `bounds`, a [[west, south], [east, north]] rectangle around the area.
 *     That rectangle was drawn to frame the camera, not to trace the neighbourhood. It is good
 *     for "is this home roughly in the area" and for fitting the map, and it is NOT a boundary.
 *   - every area file has `zones`: LAUSD *school attendance areas*. A school zone is a boundary
 *     for school assignment, not a neighbourhood, and the two disagree everywhere.
 *   - no area file carries a neighbourhood polygon. If one ever does, this module accepts it
 *     (`polygon` / `geometry`) and only then reports `verified-polygon`.
 *
 * A ZIP code is also not a neighbourhood: slugs, ZIPs and school zones overlap in different
 * ways and none of them can stand in for another. `coverageFor` therefore reports what it can
 * honestly support and nothing more; callers must surface `approximate-bounds` as approximate
 * rather than quietly treating a rectangle as the place's outline (04-data/DISCOVERY.md).
 */

export type Point = { lat: number; lon: number };

export type Bounds = { west: number; south: number; east: number; north: number };

export type Vertex = { lat: number; lon: number };

/** The dataset's own shape: [[west, south], [east, north]]. */
export type DatasetBounds = [[number, number], [number, number]];

export type CoverageKind = "verified-polygon" | "approximate-bounds" | "none";

export type Coverage = {
  kind: CoverageKind;
  /** One sentence a UI can print verbatim; never claims more than `kind` supports. */
  reason: string;
  /** Always present when `kind` is `verified-polygon` or `approximate-bounds`. */
  bounds: Bounds | null;
  /** Only present when kind is `verified-polygon`: the published ring, `lon`/`lat` pairs. */
  polygon: Array<[number, number]> | null;
  /** Where the polygon came from, so a UI can cite it; null when there is no polygon. */
  source: string | null;
};

/** An area as the neighbourhood files describe it, or as a caller passes it in. */
export type AreaLike = {
  slug?: string;
  name?: string;
  bounds?: DatasetBounds | null;
  polygon?: unknown;
  /** e.g. "LA Times mapping L.A. neighbourhood boundary, 2024". Required for verified-polygon. */
  polygonSource?: string | null;
};

export const MIN_VERTICES = 3;
/**
 * A ceiling on vertices for one filter. Real neighbourhood outlines run to a few hundred points;
 * anything far beyond that is a coastline or a mistake, and asking the feed to evaluate it is a
 * cost with no matching benefit.
 */
export const MAX_VERTICES = 100;
/**
 * Ceiling on the longitude / latitude span of a filter polygon. This is a cost guard: the app
 * only ever searches inside one city, so a polygon spanning several degrees is a bug.
 */
export const MAX_SPAN_DEGREES = 2;

/* ------------------------------------------------------------------ primitives */

export function isValidLat(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLon(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isValidPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const point = value as { lat?: unknown; lon?: unknown };
  return isValidLat(point.lat) && isValidLon(point.lon);
}

/**
 * Ray casting against the outer ring of a polygon in lon/lat. Edges are treated as straight in
 * that plane, which is what the MLS feed does with the same vertex list, so a home near an edge
 * lands on the same side of it here as upstream. The ring is closed automatically.
 */
export function pointInPolygon(point: Point, polygon: Vertex[]): boolean {
  if (!isValidPoint(point) || polygon.length < MIN_VERTICES) return false;
  const x = point.lon;
  const y = point.lat;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].lon;
    const yi = polygon[i].lat;
    const xj = polygon[j].lon;
    const yj = polygon[j].lat;
    const straddles = yi > y !== yj > y;
    if (!straddles) continue;
    const edgeX = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (x < edgeX) inside = !inside;
  }
  return inside;
}

/** Tight rectangle around a validated ring. Null when the ring is unusable. */
export function bboxFromPolygon(polygon: Vertex[]): Bounds | null {
  if (!Array.isArray(polygon) || polygon.length < MIN_VERTICES) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const vertex of polygon) {
    if (!isValidPoint(vertex)) return null;
    west = Math.min(west, vertex.lon);
    east = Math.max(east, vertex.lon);
    south = Math.min(south, vertex.lat);
    north = Math.max(north, vertex.lat);
  }
  if (!Number.isFinite(west) || !Number.isFinite(east) || !Number.isFinite(south) || !Number.isFinite(north)) return null;
  return { west, south, east, north };
}

/** Inclusive on all four edges: a home sitting exactly on a frame line belongs to the frame. */
export function withinBounds(point: Point, bounds: Bounds): boolean {
  if (!isValidPoint(point)) return false;
  if (!isValidBounds(bounds)) return false;
  return point.lon >= bounds.west && point.lon <= bounds.east && point.lat >= bounds.south && point.lat <= bounds.north;
}

export function isValidBounds(bounds: unknown): bounds is Bounds {
  if (!bounds || typeof bounds !== "object") return false;
  const box = bounds as Partial<Bounds>;
  return (
    isValidLon(box.west) &&
    isValidLon(box.east) &&
    isValidLat(box.south) &&
    isValidLat(box.north) &&
    (box.west as number) < (box.east as number) &&
    (box.south as number) < (box.north as number)
  );
}

/** The dataset's [[west, south], [east, north]] form, or null. */
export function boundsFromDataset(bounds: unknown): Bounds | null {
  if (!Array.isArray(bounds) || bounds.length !== 2) return null;
  const [min, max] = bounds as unknown[];
  if (!Array.isArray(min) || !Array.isArray(max) || min.length < 2 || max.length < 2) return null;
  const box: Bounds = { west: Number(min[0]), south: Number(min[1]), east: Number(max[0]), north: Number(max[1]) };
  return isValidBounds(box) ? box : null;
}

/** Distance in metres between two points (haversine). Used for the routing shortlist guard. */
export function distanceM(a: Point, b: Point): number {
  const radius = 6_371_000;
  const phi1 = (a.lat * Math.PI) / 180;
  const phi2 = (b.lat * Math.PI) / 180;
  const dPhi = ((b.lat - a.lat) * Math.PI) / 180;
  const dLambda = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

/* ------------------------------------------------------------------ polygons */

export type PolygonCheck = { ok: true; vertices: Vertex[]; bounds: Bounds } | { ok: false; reason: string };

/**
 * Validate a caller-supplied filter polygon. Everything that would make the upstream call
 * ambiguous or expensive is refused with a reason the API can return verbatim.
 */
export function validatePolygon(polygon: unknown): PolygonCheck {
  if (!Array.isArray(polygon)) return { ok: false, reason: "polygon must be an array of { lat, lon } objects" };
  if (polygon.length < MIN_VERTICES) return { ok: false, reason: `polygon needs at least ${MIN_VERTICES} vertices` };
  if (polygon.length > MAX_VERTICES) return { ok: false, reason: `polygon has ${polygon.length} vertices; the limit is ${MAX_VERTICES}` };
  const vertices: Vertex[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const raw = polygon[i] as { lat?: unknown; lon?: unknown } | null;
    if (!isValidPoint(raw)) return { ok: false, reason: `polygon[${i}] must have lat in [-90, 90] and lon in [-180, 180]` };
    vertices.push({ lat: raw.lat, lon: raw.lon });
  }
  const bounds = bboxFromPolygon(vertices);
  if (!bounds) return { ok: false, reason: "polygon bounds could not be computed" };
  if (bounds.east - bounds.west > MAX_SPAN_DEGREES || bounds.north - bounds.south > MAX_SPAN_DEGREES) {
    return { ok: false, reason: `polygon spans more than ${MAX_SPAN_DEGREES}° of latitude or longitude; draw a smaller area` };
  }
  if (bounds.east === bounds.west || bounds.north === bounds.south) {
    return { ok: false, reason: "polygon has no area" };
  }
  return { ok: true, vertices, bounds };
}

/**
 * What we can honestly say about an area's shape.
 *
 * The order matters: a published polygon wins, `bounds` is only ever "approximate", and a
 * school attendance zone is never consulted — a school zone is not a neighbourhood, and using
 * it here would make homes outside the area look like homes inside it.
 */
export function coverageFor(area: AreaLike): Coverage {
  const label = area.name ?? area.slug ?? "this area";

  if (area.polygon !== undefined && area.polygon !== null) {
    const check = validatePolygon(area.polygon);
    if (check.ok) {
      return {
        kind: "verified-polygon",
        reason: `A published polygon for ${label} was supplied; membership is tested against it.`,
        bounds: check.bounds,
        polygon: check.vertices.map((vertex) => [vertex.lon, vertex.lat] as [number, number]),
        source: area.polygonSource ?? null,
      };
    }
    const bounds = boundsFromDataset(area.bounds);
    return {
      kind: bounds ? "approximate-bounds" : "none",
      reason: `The polygon supplied for ${label} was rejected (${check.reason}); ${bounds ? "only the framing rectangle is available, so coverage is approximate." : "no usable shape is available."}`,
      bounds,
      polygon: null,
      source: null,
    };
  }

  const bounds = boundsFromDataset(area.bounds);
  if (bounds) {
    return {
      kind: "approximate-bounds",
      reason: `${label} has no published boundary in this dataset. Its rectangle is a framing box drawn around the area, not its outline, and school attendance zones are not neighbourhood boundaries; treat membership as approximate.`,
      bounds,
      polygon: null,
      source: null,
    };
  }

  return {
    kind: "none",
    reason: `No boundary and no usable rectangle are available for ${label}. Coverage is unknown, not empty.`,
    bounds: null,
    polygon: null,
    source: null,
  };
}
