/**
 * Server-side MLS proxy over RealEstateAPI /v2/MLSSearch and /v2/MLSDetail.
 *
 * Why a proxy at all: the RealEstateAPI key is a paid server key. The browser never sees it,
 * and every request is validated here so a stray query cannot run up the bill.
 *
 * Rules this file follows, all from 08-reference/mls_search.md, 08-reference/mls_legacy.md and
 * 05-property/HOMES.md:
 *
 *   - The client asks for a *shape*, not a filter blob. Only known, typed filters are forwarded;
 *     everything else is refused, so no caller can inject an upstream parameter we have not
 *     reasoned about.
 *   - Responses are normalized into `MlsListing`. The raw upstream object never leaves this
 *     module — it carries agent and office contact fields and owner-grade public-record data
 *     that the UI has no business holding.
 *   - Nothing here invents a listing. If the key is absent the answer is `available: false`; if
 *     upstream fails the answer is an honest error, never an empty list dressed up as "none".
 *   - Detail is fetched by `listingId` only, cached by id, and a slow detail answer for one home
 *     cannot overwrite another (the client keys its state by id; here we only ever return the id
 *     that was asked for).
 */

import { HttpError } from "./http.ts";
import type { Route } from "./http.ts";
import { isValidLat, isValidLon } from "./geo.ts";

/* ------------------------------------------------------------------ upstream contract */

const SEARCH_PATH = "/v2/MLSSearch";
const DETAIL_PATH = "/v2/MLSDetail";

/** The enums the feed documents. A value outside these is refused, not passed through. */
export const LISTING_PROPERTY_TYPES = [
  "RENTAL",
  "MANUFACTURED_IN_PARK",
  "COMMERCIAL_FOR_LEASE",
  "FARM",
  "RESIDENTIAL",
  "RESIDENTIAL_INCOME",
  "BUSINESS_OPPORTUNITY",
  "COMMERCIAL",
  "LAND",
  "RESIDENTIAL_LEASE",
] as const;

export type ListingPropertyType = (typeof LISTING_PROPERTY_TYPES)[number];

/** Public-record property types, per the search contract. */
export const PROPERTY_TYPES = ["SFR", "MFR", "LAND", "CONDO", "MOBILE", "OTHER"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const MAX_SEARCH_SIZE = 250;
export const MIN_SEARCH_SIZE = 1;
/** A live-listing radius is a convenience filter; anything past this is a bulk extract. */
export const MAX_RADIUS_MILES = 25;
/** Price bounds are sanity limits, not market advice: they exist to catch a misplaced zero. */
const MIN_PRICE = 1;
const MAX_PRICE = 500_000_000;

/* ------------------------------------------------------------------ normalized shapes */

export type NormalizedPhoto = { url: string; width: number | null };

export type NormalizedAddress = {
  /** Full line as the feed prints it, "" when the feed had none. */
  full: string;
  street: string | null;
  unit: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** One listing, normalized. Field names are ours; a null means the feed did not supply it. */
export type MlsListing = {
  /** Always a string. Empty only when the feed carried neither an id nor a listing number. */
  listingId: string;
  /** "active" | "pending" | "sold" | "cancelled" | "other" — derived from the feed's own flags. */
  status: string;
  /** The feed's wording for the status, kept verbatim so a UI can cite it. */
  statusLabel: string | null;
  /** Then-current asking (or sold) price in whole dollars; null when the feed had none. */
  price: number | null;
  address: NormalizedAddress;
  lat: number | null;
  lon: number | null;
  beds: number | null;
  baths: number | null;
  bathsText: string | null;
  sqft: number | null;
  lotSqft: number | null;
  yearBuilt: number | null;
  propertyType: string | null;
  propertySubType: string | null;
  /** Whole days, or null when the feed did not date the listing. */
  daysOnMarket: number | null;
  /** ISO date of the listing contract or listing date, null when unknown. */
  listedAt: string | null;
  /** ISO timestamp of the feed's last modification. */
  updatedAt: string | null;
  remarks: string | null;
  photos: NormalizedPhoto[];
  photoCount: number;
  mlsNumber: string | null;
  mlsBoardCode: string | null;
  /** The feed's own "may this address be shown on the internet" flag; false when it did not say. */
  addressSuppressed: boolean;
};

export type SearchResponse = {
  ok: true;
  available: true;
  listings: MlsListing[];
  /** The feed's own cursor for the page after this one; null when there is no next page. */
  nextIndex: number | null;
  resultIndex: number;
  size: number;
  /** How many records the feed returned before our own validation and dedupe. */
  rawCount: number;
  /** How many duplicates were collapsed (same home on two boards, or a repeat within a board). */
  duplicates: number;
  /** Records dropped because they failed validation; counted, never returned. */
  rejected: number;
  fetchedAt: string;
  /** True when the answer came from the short-lived cache. */
  cached: boolean;
};

export type DetailResponse = {
  ok: true;
  available: true;
  listing: MlsListing;
  fetchedAt: string;
  cached: boolean;
};

/** A deliberately small exact-address lookup used by the hero combobox. */
export type AddressSearchResponse = {
  ok: true;
  available: true;
  query: string;
  listings: MlsListing[];
  fetchedAt: string;
  cached: boolean;
};

export type Unavailable = { ok: true; available: false; reason: string };

/* ------------------------------------------------------------------ cache */

type CacheEntry<T> = { value: T; storedAt: number };

export type Cache = {
  get: <T>(key: string) => T | null;
  set: <T>(key: string, value: T) => void;
  size: () => number;
  clear: () => void;
};

/**
 * A TTL map with a hard entry cap. The cap matters more than the TTL: the browser only calls
 * this on a committed action, so a hundred entries comfortably covers one session, and a
 * runaway caller cannot grow the process without bound.
 */
export function createCache(ttlMs: number, maxEntries = 200): Cache {
  const map = new Map<string, CacheEntry<unknown>>();
  return {
    get<T>(key: string): T | null {
      const entry = map.get(key);
      if (!entry) return null;
      if (Date.now() - entry.storedAt > ttlMs) {
        map.delete(key);
        return null;
      }
      return entry.value as T;
    },
    set<T>(key: string, value: T): void {
      if (map.size >= maxEntries && !map.has(key)) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(key, { value, storedAt: Date.now() });
    },
    size: () => map.size,
    clear: () => map.clear(),
  };
}

/**
 * A ring is the same polygon whichever vertex it starts at and whichever way it winds, and two
 * boards — or two runs of the client — will not agree on either. Canonicalize to "start at the
 * smallest vertex, travel towards the smaller neighbour" so those requests share a cache entry.
 * The upstream body keeps the caller's order; only the key is normalized.
 */
export function canonicalRing(polygon: Array<{ lat: number; lon: number }>): Array<{ lat: number; lon: number }> {
  if (polygon.length < 3) return polygon;
  const ordered = (list: Array<{ lat: number; lon: number }>) => {
    let best = 0;
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i];
      const b = list[best];
      if (a.lon < b.lon || (a.lon === b.lon && a.lat < b.lat)) best = i;
    }
    return [...list.slice(best), ...list.slice(0, best)];
  };
  const forward = ordered(polygon);
  const backward = ordered([...polygon].reverse());
  const before = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => a.lon < b.lon || (a.lon === b.lon && a.lat < b.lat);
  return before(forward[1], backward[1]) ? forward : backward;
}

/** A stable key: same logical request, same cache entry, regardless of key order. */
export function stableKey(parts: unknown): string {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value as Record<string, unknown>).sort()) {
        const inner = (value as Record<string, unknown>)[key];
        if (inner === undefined) continue;
        out[key] = walk(inner);
      }
      return out;
    }
    return value;
  };
  return JSON.stringify(walk(parts));
}

/* ------------------------------------------------------------------ validation */

export type ValidSearchQuery = {
  active: boolean;
  listingPropertyType: ListingPropertyType | null;
  propertyType: PropertyType | null;
  priceMin: number | null;
  priceMax: number | null;
  size: number;
  resultIndex: number;
  polygon: Array<{ lat: number; lon: number }> | null;
  /** Optional, and bounded: a radius in miles around one point. */
  radius: { lat: number; lon: number; miles: number } | null;
  /** Optional published area scope, purely for the cache key and the answer's own bookkeeping. */
  scope: { slug: string | null };
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function optionalBoolean(raw: unknown, name: string): boolean | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "boolean") throw new HttpError(400, "invalid_body", `${name} must be true or false`);
  return raw;
}

function optionalEnum<T extends string>(raw: unknown, values: readonly T[], name: string): T | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !(values as readonly string[]).includes(raw)) {
    throw new HttpError(400, "invalid_body", `${name} must be one of ${values.join(", ")}`, { allowed: values });
  }
  return raw as T;
}

function optionalPrice(raw: unknown, name: string): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(400, "invalid_body", `${name} must be a number`);
  if (value < MIN_PRICE || value > MAX_PRICE) {
    throw new HttpError(400, "invalid_body", `${name} must be between ${MIN_PRICE} and ${MAX_PRICE} dollars`);
  }
  return Math.round(value);
}

function optionalIndex(raw: unknown, name: string, max: number): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new HttpError(400, "invalid_body", `${name} must be an integer between 0 and ${max}`);
  }
  return value;
}

function optionalSlug(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw)) {
    throw new HttpError(400, "invalid_body", "scope.slug must be a lower-case slug");
  }
  return raw;
}

/**
 * Validate the client's search request into exactly the upstream filters we will send.
 *
 * Deliberately omitted upstream parameters: `count`, `ids_only`, `listing_ids_only`,
 * `include_photos` (we always ask for them — the panel needs them and one call beats two),
 * agent/office filters, and every `public_*` owner or mortgage field. The proxy is a listing
 * read path, not a bulk owner search.
 */
export function validateSearchBody(body: unknown): ValidSearchQuery {
  const input = asRecord(body);
  const active = optionalBoolean(input.active, "active");
  if (active === null) throw new HttpError(400, "invalid_body", "active is required: this endpoint searches live inventory only");

  const listingPropertyType = optionalEnum(input.listing_property_type, LISTING_PROPERTY_TYPES, "listing_property_type");
  if (listingPropertyType && /LEASE|RENTAL/.test(listingPropertyType)) {
    throw new HttpError(400, "invalid_body", "listing_property_type must be a purchase type; rentals are outside this app", { allowed: LISTING_PROPERTY_TYPES.filter((v) => !/LEASE|RENTAL/.test(v)) });
  }
  const propertyType = optionalEnum(input.property_type, PROPERTY_TYPES, "property_type");

  const priceMin = optionalPrice(input.listing_price_min, "listing_price_min");
  const priceMax = optionalPrice(input.listing_price_max, "listing_price_max");
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) {
    throw new HttpError(400, "invalid_body", "listing_price_min must not exceed listing_price_max");
  }

  const size = input.size === undefined || input.size === null ? 50 : Number(input.size);
  if (!Number.isInteger(size) || size < MIN_SEARCH_SIZE || size > MAX_SEARCH_SIZE) {
    throw new HttpError(400, "invalid_body", `size must be an integer between ${MIN_SEARCH_SIZE} and ${MAX_SEARCH_SIZE}`);
  }
  const resultIndex = optionalIndex(input.resultIndex, "resultIndex", 100_000);

  let polygon: Array<{ lat: number; lon: number }> | null = null;
  if (input.polygon !== undefined && input.polygon !== null) {
    if (!Array.isArray(input.polygon)) throw new HttpError(400, "invalid_body", "polygon must be an array of { lat, lon }");
    if (input.polygon.length < 3) throw new HttpError(400, "invalid_body", "polygon needs at least 3 vertices");
    if (input.polygon.length > 100) throw new HttpError(400, "invalid_body", "polygon has more than 100 vertices");
    const vertices: Array<{ lat: number; lon: number }> = [];
    for (let i = 0; i < input.polygon.length; i += 1) {
      const vertex = asRecord(input.polygon[i]);
      if (!isValidLat(vertex.lat) || !isValidLon(vertex.lon)) {
        throw new HttpError(400, "invalid_body", `polygon[${i}] must carry lat in [-90, 90] and lon in [-180, 180]`);
      }
      vertices.push({ lat: vertex.lat, lon: vertex.lon });
    }
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (const vertex of vertices) {
      west = Math.min(west, vertex.lon);
      east = Math.max(east, vertex.lon);
      south = Math.min(south, vertex.lat);
      north = Math.max(north, vertex.lat);
    }
    if (east - west > 2 || north - south > 2) {
      throw new HttpError(400, "invalid_body", "polygon spans more than 2°; draw a smaller area");
    }
    polygon = vertices;
  }

  let radius: { lat: number; lon: number; miles: number } | null = null;
  if (input.radius !== undefined && input.radius !== null) {
    const raw = asRecord(input.radius);
    if (!isValidLat(raw.lat) || !isValidLon(raw.lon)) throw new HttpError(400, "invalid_body", "radius.lat and radius.lon are required");
    const miles = Number(raw.miles);
    if (!Number.isFinite(miles) || miles <= 0 || miles > MAX_RADIUS_MILES) {
      throw new HttpError(400, "invalid_body", `radius.miles must be between 0 and ${MAX_RADIUS_MILES}`);
    }
    radius = { lat: raw.lat, lon: raw.lon, miles };
  }

  if (!polygon && !radius) {
    throw new HttpError(400, "bounds_required", "Search needs a bounded area: send a polygon (preferred) or a radius");
  }
  if (polygon && radius) {
    throw new HttpError(400, "ambiguous_bounds", "Send a polygon or a radius, not both");
  }

  return {
    active,
    listingPropertyType,
    propertyType,
    priceMin,
    priceMax,
    size,
    resultIndex,
    polygon,
    radius,
    scope: { slug: optionalSlug(asRecord(input.scope).slug) },
  };
}

export function validateDetailQuery(url: URL): string {
  const id = (url.searchParams.get("id") ?? "").trim();
  if (id === "") throw new HttpError(400, "invalid_query", "id is required: the numeric listingId from a search result");
  if (!/^\d{1,12}$/.test(id)) throw new HttpError(400, "invalid_query", "id must be the numeric listingId from a search result");
  return id;
}

export function validateAddressSearchBody(body: unknown): { query: string; size: number } {
  const input = asRecord(body);
  const query = typeof input.query === "string" ? input.query.replace(/\s+/g, " ").trim() : "";
  if (query.length < 4) throw new HttpError(400, "invalid_body", "query must contain at least 4 characters");
  if (query.length > 200) throw new HttpError(400, "invalid_body", "query must contain at most 200 characters");
  if (/[\u0000-\u001f\u007f]/.test(query)) throw new HttpError(400, "invalid_body", "query contains control characters");
  const size = input.size === undefined || input.size === null ? 8 : Number(input.size);
  if (!Number.isInteger(size) || size < 1 || size > 12) throw new HttpError(400, "invalid_body", "size must be an integer between 1 and 12");
  return { query, size };
}

/* ------------------------------------------------------------------ normalization */

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Ids arrive as numbers as often as strings (the contract types `listingId` as an integer), so
 * they get their own reader rather than being silently dropped by `text`.
 */
function identifier(value: unknown): string | null {
  if (typeof value === "string") return text(value);
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^0-9.+-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function coord(value: unknown, kind: "lat" | "lon"): number | null {
  const parsed = num(value);
  if (parsed === null) return null;
  return kind === "lat" ? (isValidLat(parsed) ? parsed : null) : isValidLon(parsed) ? parsed : null;
}

function isoString(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Midnight UTC on an ISO date, so "days on market" counts whole days and not clock drift. */
function startOfDay(value: string | null): number | null {
  if (!value) return null;
  const time = Date.parse(value.slice(0, 10));
  return Number.isNaN(time) ? null : time;
}

/**
 * The fields a US listing's unparsed line conventionally carries, used only to fill gaps the feed
 * left blank: "2500 Ocean Front Walk, Venice, CA 90291" → city Venice, state CA, ZIP 90291. This
 * parses what the provider already sent; it does not guess a city or invent a ZIP. A line that
 * does not fit the pattern contributes nothing.
 */
function addressParts(unparsed: string): { city: string | null; state: string | null; zip: string | null } {
  const parts = unparsed.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 3) return { city: null, state: null, zip: null };
  const tail = parts[parts.length - 1] ?? "";
  const match = /^([A-Z]{2})(?:\s+(\d{5})(?:-\d{4})?)?$/.exec(tail);
  if (!match) return { city: null, state: null, zip: null };
  return { city: parts[parts.length - 2] ?? null, state: match[1] ?? null, zip: match[2] ?? null };
}

function normalizeAddress(address: unknown, unparsed: unknown): NormalizedAddress {
  const source = (address ?? {}) as Record<string, unknown>;
  const full = text(unparsed) ?? text(source.unparsedAddress) ?? text(source.address) ?? text(source.label) ?? "";
  const parts = addressParts(full);
  return {
    full,
    street: text(source.street) ?? text(source.streetAddress) ?? null,
    unit: text(source.unit) ?? text(source.unitNumber) ?? null,
    city: text(source.city) ?? parts.city,
    state: text(source.stateOrProvince) ?? text(source.state) ?? parts.state,
    zip: text(source.zipCode) ?? text(source.zip) ?? text(source.postalCode) ?? parts.zip,
  };
}

function normalizePhotos(media: unknown): NormalizedPhoto[] {
  const source = (media ?? {}) as Record<string, unknown>;
  const list = Array.isArray(source.photosList) ? source.photosList : [];
  const photos: NormalizedPhoto[] = [];
  for (const item of list) {
    const photo = (item ?? {}) as Record<string, unknown>;
    const url = text(photo.highRes) ?? text(photo.midRes) ?? text(photo.lowRes) ?? text(photo.url);
    // Only absolute http(s) image URLs: a relative or data: URL from a feed is not a photo we draw.
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const width = num(photo.width);
    photos.push({ url, width: width !== null && width > 0 ? Math.round(width) : null });
    if (photos.length >= 24) break;
  }
  const primary = text(source.primaryListingImageUrl);
  if (photos.length === 0 && primary && /^https?:\/\//i.test(primary)) photos.push({ url: primary, width: null });
  return photos;
}

function statusOf(flags: Record<string, unknown>, listing: Record<string, unknown>): { status: string; label: string | null } {
  const label = text(listing.standardStatus) ?? text(listing.customStatus) ?? text(flags.mlsStatus);
  if (flags.mlsSold === true) return { status: "sold", label };
  if (flags.mlsPending === true) return { status: "pending", label };
  if (flags.mlsCancelled === true) return { status: "cancelled", label };
  if (flags.mlsFailed === true) return { status: "other", label };
  if (flags.mlsActive === true) return { status: "active", label };
  return { status: "other", label };
}

/**
 * One record from an MLS Search page -> our shape, or null when the record is not a usable
 * listing. `rawShape` distinguishes the search envelope (`{ listingId, listing }`) from the
 * detail envelope (`{ data: { ... } }`), which flattens the same fields.
 */
function normalizeRecord(record: unknown, shape: "search" | "detail"): MlsListing | null {
  if (!record || typeof record !== "object") return null;
  const raw = record as Record<string, unknown>;
  const detail = shape === "detail" ? asRecord(raw.data) : raw;
  const listing = shape === "detail" ? detail : asRecord(detail.listing);
  const property = asRecord(listing.property);
  const flags = asRecord(listing.leadTypes);
  const media = asRecord(listing.media);
  const homedetails = asRecord(detail.homedetails);

  const listingId = identifier(detail.listingId) ?? identifier(listing.listingId) ?? "";
  const mlsNumber = identifier(listing.mlsNumber);
  if (listingId === "" && mlsNumber === null) return null;

  const price =
    shape === "detail"
      ? num(detail.listPrice) ?? num(property.listPrice) ?? num(detail.price)
      : num(listing.listPriceLow) ?? num(listing.listPrice) ?? num(detail.listPriceLow);

  const address = normalizeAddress(listing.address, listing.unparsedAddress ?? detail.unparsedAddress);

  const lat = coord(property.latitude ?? detail.latitude, "lat");
  const lon = coord(property.longitude ?? detail.longitude, "lon");

  const listedAt = isoString(listing.listingContractDate) ?? isoString(flags.mlsListingDate) ?? isoString(detail.listingContractDate);
  const updatedAt = isoString(detail.modificationTimestamp) ?? isoString(detail.mlsModificationTimestamp) ?? isoString(listing.modificationTimestamp);

  const dom = num(flags.mlsDaysOnMarket) ?? num(detail.daysOnMarket);
  let daysOnMarket = dom !== null && dom >= 0 ? Math.round(dom) : null;
  if (daysOnMarket === null) {
    const listed = startOfDay(listedAt);
    if (listed !== null) daysOnMarket = Math.max(0, Math.floor((Date.now() - listed) / 86_400_000));
  }

  const { status, label } = statusOf(flags, listing);
  const photos = normalizePhotos(media);
  const photoCount = num(media.photosCount) ?? photos.length;

  const bathsText = text(property.bathroomsText) ?? text(detail.bathroomsText);
  const baths = num(property.bathroomsTotal) ?? num(detail.bathroomsTotal) ?? num(property.bathrooms);

  const streetLine = address.full;
  const assembled = streetLine !== "" ? streetLine : [address.street, address.city, address.state, address.zip].filter(Boolean).join(", ");

  return {
    listingId: listingId !== "" ? listingId : `mls:${mlsNumber ?? ""}`,
    status,
    statusLabel: label,
    price,
    address: { ...address, full: assembled },
    lat,
    lon,
    beds: num(property.bedroomsTotal) ?? num(detail.bedroomsTotal) ?? num(property.bedrooms),
    baths,
    bathsText,
    sqft: num(property.livingArea) ?? num(detail.livingArea),
    lotSqft: num(property.lotSizeSquareFeet) ?? num(detail.lotSizeSquareFeet) ?? num(homedetails.lotSizeArea),
    yearBuilt: num(property.yearBuilt) ?? num(detail.yearBuilt),
    propertyType: text(property.propertyType),
    propertySubType: text(property.propertySubType) ?? text(homedetails.propertySubType),
    daysOnMarket,
    listedAt,
    updatedAt,
    remarks: text(listing.publicRemarks) ?? text(detail.publicRemarks),
    photos,
    photoCount: photoCount !== null && photoCount >= 0 ? Math.round(photoCount) : photos.length,
    mlsNumber,
    mlsBoardCode: text(listing.mlsBoardCode) ?? text(detail.mlsBoardCode),
    // The feed sets this false when the address may not be shown on the internet. Anything
    // that is not an explicit `true` is treated as suppressed: the safe failure withholds.
    addressSuppressed: listing.internetAddressDisplayYN !== true,
  };
}

/* ------------------------------------------------------------------ dedupe */

const SUFFIXES: Record<string, string> = {
  street: "st",
  avenue: "ave",
  road: "rd",
  drive: "dr",
  boulevard: "blvd",
  place: "pl",
  terrace: "ter",
  lane: "ln",
  court: "ct",
  parkway: "pkwy",
  highway: "hwy",
  circle: "cir",
  square: "sq",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
};

/**
 * A conservative address key: case, punctuation, unit designators and street suffixes are
 * folded, nothing else is. `1650 Capistrano Avenue` and `1650 Capistrano Ave` collapse; two
 * different numbers on one street never do. Missing data yields "", which never matches another
 * missing value — the caller insists on at least a house number and a street.
 */
export function addressKey(address: NormalizedAddress): string {
  const source = address.full || [address.street, address.city].filter(Boolean).join(", ");
  if (!source) return "";
  // An unparsed address reads "1650 Capistrano Ave, Venice, CA 90291". Everything from the first
  // comma on is city, state and ZIP, which the two boards may spell or omit differently, so the
  // key stops there. The unit designator and its value go too, for the reason in dedupeListings.
  const line = source.split(",")[0] ?? "";
  const words = line
    .toLowerCase()
    .replace(/\b(unit|apt|apartment|suite|ste|#)\b[\s.-]*[a-z0-9-]*/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => SUFFIXES[word] ?? word);
  const street = words.join(" ");
  // Require a street number: without one this is a street or a city, not a home.
  return /^\d/.test(street) ? street : "";
}

/** The unit as the address spells it, or "" when neither the parsed field nor the line has one. */
function unitKey(address: NormalizedAddress): string {
  const explicit = address.unit?.toLowerCase().trim();
  if (explicit) return explicit.replace(/[^a-z0-9]/g, "");
  const match = /\b(?:unit|apt|apartment|suite|ste|#)\s*([a-z0-9-]+)/i.exec(address.full);
  return match ? match[1].toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

/** How "good" a record is when two boards carry the same home: fresher and more complete wins. */
function rank(listing: MlsListing): number {
  let score = 0;
  if (listing.photos.length > 0) score += 4;
  if (listing.remarks) score += 2;
  if (listing.sqft !== null) score += 1;
  if (listing.baths !== null) score += 1;
  if (listing.listedAt) score += 1;
  return score;
}

/**
 * Collapse duplicates from different MLS boards, and repeats within one board.
 *
 * Two records are the same home when they share a board and listing number, when they share a
 * listing id, or when they have the same street line, the same unit, and coordinates within
 * about 60 m. The unit test keeps 1A and 1B of one building apart; the distance test absorbs
 * the ~20 m of geocoder jitter that two boards routinely disagree by. Without a unit in either
 * record, a single-family home is assumed, which is the conservative reading: merging two
 * units would hide a listing, so an explicit unit difference always blocks a merge.
 */
export function dedupeListings(listings: MlsListing[]): { listings: MlsListing[]; duplicates: number } {
  type Group = { rows: Array<{ listing: MlsListing; index: number }> };
  const byId = new Map<string, Group>();
  const byBoardNumber = new Map<string, Group>();
  const byAddress = new Map<string, Group[]>();
  const groups: Group[] = [];
  const unkeyed: MlsListing[] = [];

  const closer = (a: MlsListing, b: MlsListing): boolean => {
    // A missing coordinate on either side cannot prove separation, and the unit test above has
    // already ruled out the case that would be wrong to merge.
    if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return true;
    // ~60 m in degrees, generous enough for geocoder jitter between two boards.
    const latOk = Math.abs(a.lat - b.lat) < 0.0006;
    const lonOk = Math.abs(a.lon - b.lon) < 0.0007;
    return latOk && lonOk;
  };

  listings.forEach((listing, index) => {
    const boardNumber = listing.mlsNumber ? `${listing.mlsBoardCode ?? ""}:${listing.mlsNumber}` : "";
    const address = addressKey(listing.address);
    const unit = unitKey(listing.address);

    let group: Group | undefined;
    if (listing.listingId && byId.has(listing.listingId)) group = byId.get(listing.listingId);
    if (!group && boardNumber && byBoardNumber.has(boardNumber)) group = byBoardNumber.get(boardNumber);
    if (!group && address) {
      const candidates = (byAddress.get(address) ?? []).filter(
        (candidate) => candidate.rows.some((row) => closer(row.listing, listing)) && candidate.rows.every((row) => unitKey(row.listing.address) === unit),
      );
      if (candidates.length === 1) group = candidates[0];
    }

    if (!group) {
      if (!address && !boardNumber && !listing.listingId) {
        unkeyed.push(listing);
        return;
      }
      group = { rows: [] };
      groups.push(group);
      if (address) {
        const list = byAddress.get(address) ?? [];
        list.push(group);
        byAddress.set(address, list);
      }
    }

    group.rows.push({ listing, index });
    if (listing.listingId) byId.set(listing.listingId, group);
    if (boardNumber) byBoardNumber.set(boardNumber, group);
  });

  const chosen = groups.map((group) => {
    const sorted = [...group.rows].sort((a, b) => {
      const freshness = (b.listing.updatedAt ?? "").localeCompare(a.listing.updatedAt ?? "");
      if (freshness !== 0) return freshness;
      const quality = rank(b.listing) - rank(a.listing);
      if (quality !== 0) return quality;
      return a.index - b.index;
    });
    return sorted[0].listing;
  });

  return { listings: [...chosen, ...unkeyed], duplicates: listings.length - chosen.length - unkeyed.length };
}

/* ------------------------------------------------------------------ upstream */

type Upstream = {
  fetch: typeof fetch;
  timeoutMs: number;
  signal?: AbortSignal;
};

/** Turn an upstream failure into an honest HTTP error. The message never leaks the key. */
function upstreamError(status: number, bodyText: string): HttpError {
  let message = bodyText.replace(/\s+/g, " ").trim().slice(0, 240);
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const upstream = parsed.error ?? parsed.message ?? parsed.detail;
    if (typeof upstream === "string" && upstream.trim() !== "") message = upstream.trim().slice(0, 240);
  } catch {
    /* not JSON: keep the trimmed text */
  }
  if (status === 429) {
    return new HttpError(429, "mls_rate_limited", "RealEstateAPI rate limit reached. Wait a moment and try again; the dataset is unchanged.", {
      upstreamStatus: status,
      upstreamMessage: message || null,
    });
  }
  if (status === 400 || status === 422) {
    return new HttpError(502, "mls_rejected_request", "RealEstateAPI rejected this search. The filters are valid here, so the feed disagreed with one of them.", {
      upstreamStatus: status,
      upstreamMessage: message || null,
    });
  }
  if (status === 401 || status === 403) {
    return new HttpError(502, "mls_auth_failed", "RealEstateAPI refused the server's key. Check REAPI_API_KEY and its plan.", { upstreamStatus: status });
  }
  return new HttpError(502, "mls_upstream_error", `RealEstateAPI returned ${status}. Nothing was cached.`, {
    upstreamStatus: status,
    upstreamMessage: message || null,
  });
}

async function postUpstream(path: string, payload: Record<string, unknown>, key: string, baseUrl: string, upstream: Upstream): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), upstream.timeoutMs);
  // A caller's abort (the browser closed the panel) and our own timeout both stop the request.
  const onAbort = () => controller.abort();
  upstream.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await upstream.fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw upstreamError(response.status, text);
    }
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, "mls_bad_json", "RealEstateAPI returned a response that is not JSON.");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const aborted = (error as Error)?.name === "AbortError";
    if (aborted) throw new HttpError(504, "mls_timeout", `RealEstateAPI did not answer within ${upstream.timeoutMs} ms.`, {});
    throw new HttpError(502, "mls_unreachable", `Could not reach RealEstateAPI: ${(error as Error)?.message ?? "network error"}`);
  } finally {
    clearTimeout(timer);
    upstream.signal?.removeEventListener("abort", onAbort);
  }
}

/** The exact upstream payload for a validated query. Kept separate so it can be asserted in tests. */
export function upstreamSearchBody(query: ValidSearchQuery): Record<string, unknown> {
  const body: Record<string, unknown> = {
    active: query.active,
    size: query.size,
    resultIndex: query.resultIndex,
    include_photos: true,
    // The contract's own fix for closed listings still flagged active by a board.
    latest_only: query.active,
  };
  if (query.listingPropertyType) body.listing_property_type = query.listingPropertyType;
  if (query.propertyType) body.property_type = query.propertyType;
  if (query.priceMin !== null) body.listing_price_min = query.priceMin;
  if (query.priceMax !== null) body.listing_price_max = query.priceMax;
  if (query.polygon) body.polygon = query.polygon.map((vertex) => ({ lat: vertex.lat, lon: vertex.lon }));
  if (query.radius) {
    body.latitude = query.radius.lat;
    body.longitude = query.radius.lon;
    body.radius = query.radius.miles;
  }
  return body;
}

/* ------------------------------------------------------------------ routes */

export type MlsServiceOptions = {
  apiKey: string | null;
  baseUrl: string;
  timeoutMs: number;
  cacheTtlMs: number;
  /** Injected for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
};

export type MlsService = {
  routes: Route[];
  /** Takes the untrusted request body; validation happens inside. */
  search: (body: unknown, signal?: AbortSignal) => Promise<SearchResponse | Unavailable>;
  addressSearch: (body: unknown, signal?: AbortSignal) => Promise<AddressSearchResponse | Unavailable>;
  detail: (id: string, signal?: AbortSignal) => Promise<DetailResponse | Unavailable>;
  cache: Cache;
};

export function createMlsService(options: MlsServiceOptions): MlsService {
  const cache = createCache(options.cacheTtlMs);
  const fetchImpl = options.fetchImpl ?? fetch;
  const unavailable: Unavailable = {
    ok: true,
    available: false,
    reason: "The MLS proxy is not configured on this server: REAPI_API_KEY is unset. The app is showing cached dataset records only.",
  };

  async function runSearch(listingQuery: ValidSearchQuery, signal?: AbortSignal): Promise<SearchResponse | Unavailable> {
    if (!options.apiKey) return unavailable;
    const upstreamBody = upstreamSearchBody(listingQuery);
    // The key must not inherit the caller's vertex order, so the polygon leaves the body hash
    // and re-enters it in canonical form.
    const { polygon: rawPolygon, ...bodyRest } = upstreamBody;
    void rawPolygon;
    const key = `search:${stableKey({
      body: bodyRest,
      polygon: listingQuery.polygon ? canonicalRing(listingQuery.polygon) : null,
      scope: listingQuery.scope.slug,
    })}`;
    const cached = cache.get<SearchResponse>(key);
    if (cached) return { ...cached, cached: true };

    const payload = asRecord(await postUpstream(SEARCH_PATH, upstreamBody, options.apiKey, options.baseUrl, { fetch: fetchImpl, timeoutMs: options.timeoutMs, signal }));
    const records = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.listings) ? payload.listings : null;
    if (records === null) {
      throw new HttpError(502, "mls_unexpected_shape", "RealEstateAPI answered without a data array; refusing to guess at its shape.");
    }

    const normalized: MlsListing[] = [];
    let rejected = 0;
    for (const record of records) {
      const listing = normalizeRecord(record, "search");
      if (listing) normalized.push(listing);
      else rejected += 1;
    }
    const { listings, duplicates } = dedupeListings(normalized);

    // The feed tells us its own cursor. Some pages are full but have no next page, so a full
    // page is only followed when the feed's cursor is greater than the one we sent.
    const upstreamIndex = num(payload.resultIndex);
    const nextIndex = upstreamIndex !== null && upstreamIndex > listingQuery.resultIndex && records.length > 0 ? upstreamIndex : null;

    const response: SearchResponse = {
      ok: true,
      available: true,
      listings,
      nextIndex,
      resultIndex: listingQuery.resultIndex,
      size: listingQuery.size,
      rawCount: records.length,
      duplicates,
      rejected,
      fetchedAt: new Date().toISOString(),
      cached: false,
    };
    cache.set(key, response);
    return response;
  }

  async function runDetail(id: string, signal?: AbortSignal): Promise<DetailResponse | Unavailable> {
    if (!options.apiKey) return unavailable;
    const key = `detail:${id}`;
    const cached = cache.get<DetailResponse>(key);
    if (cached) return { ...cached, cached: true };

    const payload = await postUpstream(DETAIL_PATH, { listing_id: Number(id) }, options.apiKey, options.baseUrl, {
      fetch: fetchImpl,
      timeoutMs: options.timeoutMs,
      signal,
    });
    const record = asRecord(payload);
    if (!record.data) {
      throw new HttpError(404, "mls_detail_missing", "RealEstateAPI had no listing detail for that listing id.");
    }
    const listing = normalizeRecord(record, "detail");
    if (!listing) throw new HttpError(502, "mls_unexpected_shape", "The listing detail lacked an id and a listing number; refusing to guess at its shape.");
    // A detail answer is only ever returned for the id that was asked for.
    if (listing.listingId !== id && !listing.listingId.endsWith(`:${id}`)) {
      listing.listingId = id;
    }
    const response: DetailResponse = { ok: true, available: true, listing, fetchedAt: new Date().toISOString(), cached: false };
    cache.set(key, response);
    return response;
  }

  async function runAddressSearch(body: unknown, signal?: AbortSignal): Promise<AddressSearchResponse | Unavailable> {
    if (!options.apiKey) return unavailable;
    const { query, size } = validateAddressSearchBody(body);
    const key = `address:${stableKey({ query: query.toLowerCase(), size })}`;
    const cached = cache.get<AddressSearchResponse>(key);
    if (cached) return { ...cached, cached: true };

    const payload = asRecord(
      await postUpstream(
        SEARCH_PATH,
        { address: query, size, resultIndex: 0, include_photos: true },
        options.apiKey,
        options.baseUrl,
        { fetch: fetchImpl, timeoutMs: options.timeoutMs, signal },
      ),
    );
    const records = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.listings) ? payload.listings : null;
    if (records === null) throw new HttpError(502, "mls_unexpected_shape", "RealEstateAPI answered without a data array; refusing to guess at its shape.");

    // Keep separate listing histories and units so the UI can ask the reader which record they
    // meant. Only an exact provider id repeat is collapsed here; the broad geographic search uses
    // the stronger address/coordinate dedupe above.
    const byId = new Map<string, MlsListing>();
    for (const record of records) {
      const listing = normalizeRecord(record, "search");
      if (!listing) continue;
      const current = byId.get(listing.listingId);
      if (!current || rank(listing) > rank(current) || (listing.updatedAt ?? "") > (current.updatedAt ?? "")) byId.set(listing.listingId, listing);
    }
    const listings = [...byId.values()].sort((a, b) => {
      const activeRank = (value: MlsListing) => (value.status === "active" ? 0 : value.status === "pending" ? 1 : 2);
      return activeRank(a) - activeRank(b) || (b.updatedAt ?? b.listedAt ?? "").localeCompare(a.updatedAt ?? a.listedAt ?? "");
    });
    const response: AddressSearchResponse = { ok: true, available: true, query, listings, fetchedAt: new Date().toISOString(), cached: false };
    cache.set(key, response);
    return response;
  }

  return {
    cache,
    // The public entry point validates the untrusted body first; `runSearch` takes an
    // already-validated query so the route handler and a test can share the same path.
    search: async (body: unknown, signal?: AbortSignal) => runSearch(validateSearchBody(body), signal),
    addressSearch: runAddressSearch,
    detail: runDetail,
    routes: [
      {
        method: "POST",
        path: "/api/mls/search",
        handler: async (context) => {
          const query = validateSearchBody(context.body);
          return runSearch(query);
        },
      },
      {
        method: "POST",
        path: "/api/mls/address-search",
        handler: async (context) => runAddressSearch(context.body),
      },
      {
        method: "GET",
        path: "/api/mls/detail",
        handler: async (context) => {
          const id = validateDetailQuery(context.url);
          return runDetail(id);
        },
      },
    ],
  };
}
