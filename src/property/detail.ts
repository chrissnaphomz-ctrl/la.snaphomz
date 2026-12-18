/**
 * The optional MLS detail client.
 *
 * The static build carries only the tuple fields (lon, lat, price, sqft, kind, beds, month, listing
 * id, address). Everything else — baths, year built, photos, remarks, schools, agent — exists only
 * behind the optional property server (`VITE_PROPERTY_API`). This module asks it for one listing at
 * a time, caches the answer by listing id, and never invents a field: anything the server did not
 * send stays null and the panel drops that row.
 *
 * Without `VITE_PROPERTY_API` configured, `fetchDetail` answers "unavailable" immediately and makes
 * no network call at all, so the app runs on the cached dataset alone.
 */

import { PROPERTY_API } from "../lib/config";
import type { PropertyDetail } from "./types";

/** What the detail endpoint may answer. Aborts are thrown, not returned, so callers can tell them apart. */
export type DetailFetch =
  | { status: "ready"; listingId: string; detail: PropertyDetail }
  | { status: "unavailable"; listingId: string; reason: string };

/** Answers already received, by listing id. Only successful parses are kept. */
const cache = new Map<string, PropertyDetail>();

/** How long one detail request may take before it is reported as unavailable. */
const TIMEOUT_MS = 12_000;

export function clearDetailCache(): void {
  cache.clear();
}

/** True when this listing's detail is already cached (the panel can skip its skeleton). */
export function hasCachedDetail(listingId: string): boolean {
  return cache.has(listingId);
}

type Raw = Record<string, unknown>;

function asRecord(value: unknown): Raw | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
}

function text(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** A finite number from a number or a numeric string ("1,234", "$1,234", "3"). Anything else is null. */
function number(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function first(...values: unknown[]): unknown {
  for (const value of values) if (value !== null && value !== undefined && value !== "") return value;
  return null;
}

function photosOf(media: Raw | null, raw: Raw): string[] {
  const list = media?.photosList;
  if (Array.isArray(list)) {
    const urls: string[] = [];
    for (const entry of list) {
      const photo = asRecord(entry);
      if (!photo) continue;
      const url = text(first(photo.midRes, photo.highRes, photo.lowRes, photo.url));
      if (url) urls.push(url);
    }
    return urls;
  }
  // A server that already normalised the page may hand over plain URLs.
  const plain = raw.photos;
  if (Array.isArray(plain)) {
    return plain
      .map((entry) => text(entry) ?? text(asRecord(entry)?.url))
      .filter((url): url is string => Boolean(url));
  }
  return [];
}

function schoolsOf(raw: Raw): PropertyDetail["schools"] {
  const schools = asRecord(raw.schools);
  if (!schools) {
    const list = raw.schools;
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry) => {
      const school = asRecord(entry);
      const name = text(school?.name);
      return name ? [{ kind: text(school?.kind) ?? "", name, level: text(school?.level) }] : [];
    });
  }
  const named = (kind: string, value: unknown) => {
    const name = text(value);
    return name ? [{ kind, name, level: null }] : [];
  };
  return [
    ...named("E", schools.elementarySchool),
    ...named("M", schools.middleOrJuniorSchool),
    ...named("H", schools.highSchool),
  ];
}

function agentOf(raw: Raw): PropertyDetail["agent"] {
  const agent = asRecord(raw.listingAgent) ?? asRecord(raw.agent);
  const office = asRecord(raw.listingOffice);
  const name = text(first(agent?.fullName, agent?.name, raw.agentName));
  const phone = text(first(agent?.phone, raw.agentPhone));
  const officeName = text(first(office?.name, raw.officeName));
  if (!name && !phone && !officeName) return null;
  return { name, phone, office: officeName };
}

function assessorOf(raw: Raw): PropertyDetail["assessor"] {
  const assessor = asRecord(raw.assessor);
  if (!assessor) return null;
  const value = {
    assessedValue: number(assessor.assessedValue),
    lastSalePrice: number(assessor.lastSalePrice),
    lastSaleDate: text(assessor.lastSaleDate),
    floodZone: text(assessor.floodZone),
  };
  const any = Object.values(value).some((field) => field !== null);
  return any ? value : null;
}

/**
 * Read one listing's detail out of whatever the server sent: the documented MLSDetail shape
 * (`data.property.bathroomsTotal`, `data.media.photosList`, …), or a page the server already
 * normalised. A field neither shape carries is null.
 */
function normalize(raw: Raw, fetchedAt: string): PropertyDetail {
  const property = asRecord(raw.property);
  const home = asRecord(raw.homedetails);
  const media = asRecord(raw.media);
  const photos = photosOf(media, raw);
  const photoCount = number(first(media?.photosCount, raw.photoCount)) ?? photos.length;

  return {
    fetchedAt,
    status: text(first(raw.standardStatus, raw.status, raw.customStatus)),
    listingDate: text(first(raw.listingContractDate, raw.listingDate)),
    daysOnMarket: number(first(raw.daysOnMarket, raw.dom)),
    pricePerSqFt: number(first(raw.pricePerSqFt, raw.pricePerSqft)),
    baths: number(first(raw.baths, property?.bathroomsTotal, property?.bathroomsFull)),
    bathsText: text(first(raw.bathsText, property?.bathroomsText)),
    yearBuilt: number(first(raw.yearBuilt, property?.yearBuilt)),
    lotSqft: number(first(raw.lotSqft, property?.lotSizeSquareFeet, home?.lotSizeArea)),
    hoaFee: number(first(raw.hoaFee, property?.associationFee)),
    propertyType: text(first(raw.propertyType, property?.propertyType)),
    propertySubType: text(first(raw.propertySubType, property?.propertySubType)),
    remarks: text(first(raw.remarks, raw.publicRemarks)),
    photos,
    photoCount,
    agent: agentOf(raw),
    schools: schoolsOf(raw),
    assessor: assessorOf(raw),
  };
}

/** The listing id a response names, so a slow answer for home A can be caught before it lands on B. */
function responseListingId(body: Raw): string | null {
  const data = asRecord(body.data);
  const detail = asRecord(body.detail);
  const page = asRecord(body.page);
  const listing = asRecord(body.listing);
  return text(first(body.listingId, body.listing_id, data?.listingId, data?.listing_id, detail?.listingId, page?.listingId, listing?.listingId));
}

function abortError(): DOMException {
  return new DOMException("The listing request was cancelled.", "AbortError");
}

/**
 * Ask the property server for one listing's detail.
 *
 * - No `VITE_PROPERTY_API`: answers `unavailable` at once, without touching the network.
 * - Cached by listing id: a second open of the same home resolves from memory.
 * - Abort-safe: an aborted request throws a DOMException named "AbortError" and caches nothing.
 * - Id-checked: an answer whose listing id is not the one asked for is refused, so a late response
 *   for home A can never be shown as home B.
 */
export async function fetchDetail(listingId: string, signal?: AbortSignal): Promise<DetailFetch> {
  const id = listingId.trim();
  if (!id) return { status: "unavailable", listingId: id, reason: "This home has no listing id, so there is no MLS detail to fetch." };
  // PROPERTY_API empty means same origin: the dev server forwards /api/mls/detail to RealEstateAPI.
  const cached = cache.get(id);
  if (cached) return { status: "ready", listingId: id, detail: cached };
  if (signal?.aborted) throw abortError();

  const controller = new AbortController();
  const forward = () => controller.abort();
  signal?.addEventListener("abort", forward, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);

  try {
    // `/api/mls/detail` is the path the server actually serves (`server/mls.ts`). The front end used
    // to ask for `/api/listing`, which nothing answers, so detail never loaded even with a key.
    const response = await fetch(`${PROPERTY_API}/api/mls/detail?id=${encodeURIComponent(id)}`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (signal?.aborted) throw abortError();
    if (!response.ok) {
      // The server answers 4xx/5xx with `{ok:false, message}`; use its words when it has any.
      const failed = asRecord(await response.json().catch(() => null));
      const said = failed ? (text(failed.message) ?? text(failed.error)) : null;
      return {
        status: "unavailable",
        listingId: id,
        reason: said ? `The listing API answered HTTP ${response.status}: ${said}` : `The listing API answered HTTP ${response.status}.`,
      };
    }
    const body = asRecord(await response.json().catch(() => null));
    if (!body) return { status: "unavailable", listingId: id, reason: "The listing API sent something that is not a listing." };
    // A correctly configured server that holds no key still answers 200, with `available: false` and
    // a reason. That is the honest "no MLS detail here" case, and its own wording is the best copy.
    if (body.available === false) {
      return {
        status: "unavailable",
        listingId: id,
        reason: text(body.reason) ?? "The listing API is not configured, so only the cached dataset is shown.",
      };
    }
    if (body.ok === false) {
      return { status: "unavailable", listingId: id, reason: text(body.message) ?? text(body.error) ?? "The listing API could not find this home." };
    }
    // RealEstateAPI reports failures as HTTP 200 with a statusCode/errorMessage envelope.
    if (typeof body.statusCode === "number" && body.statusCode >= 400) {
      return { status: "unavailable", listingId: id, reason: text(body.errorMessage) ?? text(body.message) ?? `The listing API answered ${body.statusCode}.` };
    }
    const normalizedListing = asRecord(body.listing);
    const upstreamData = asRecord(body.data);
    if ((!upstreamData || Object.keys(upstreamData).length === 0) && !normalizedListing) {
      return { status: "unavailable", listingId: id, reason: "The listing API had no detail for this home." };
    }
    const answered = responseListingId(body);
    if (answered !== null && answered !== id) {
      return { status: "unavailable", listingId: id, reason: "The listing API answered for a different home." };
    }
    const source = normalizedListing ?? asRecord(body.detail) ?? upstreamData ?? asRecord(body.page) ?? body;
    const detail = normalize(source, new Date().toISOString());
    cache.set(id, detail);
    return { status: "ready", listingId: id, detail };
  } catch (error) {
    if (signal?.aborted) throw abortError();
    if (timedOut) return { status: "unavailable", listingId: id, reason: "The listing API did not answer in time." };
    if ((error as Error)?.name === "AbortError") throw abortError();
    const message = error instanceof Error && error.message ? error.message : "unknown error";
    return { status: "unavailable", listingId: id, reason: `Could not reach the listing API (${message}).` };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}
