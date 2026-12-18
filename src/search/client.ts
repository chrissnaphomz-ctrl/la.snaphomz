import { PROPERTY_API } from "../lib/config";
import type { PropertyDetail, PropertyRecord } from "../property/types";

export type MlsCandidate = {
  listingId: string;
  status: string;
  statusLabel: string | null;
  price: number | null;
  address: { full: string; street: string | null; unit: string | null; city: string | null; state: string | null; zip: string | null };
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
  daysOnMarket: number | null;
  listedAt: string | null;
  updatedAt: string | null;
  remarks: string | null;
  photos: Array<{ url: string; width: number | null }>;
  photoCount: number;
  mlsNumber: string | null;
  mlsBoardCode: string | null;
  addressSuppressed: boolean;
};

export type AddressSearchResult =
  | { status: "ready"; query: string; candidates: MlsCandidate[] }
  | { status: "unavailable"; query: string; reason: string };

type Raw = Record<string, unknown>;
const cache = new Map<string, MlsCandidate[]>();

function record(value: unknown): Raw | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function candidate(value: unknown): MlsCandidate | null {
  const raw = record(value);
  const address = record(raw?.address);
  const id = text(raw?.listingId);
  if (!raw || !address || !id) return null;
  const photos = Array.isArray(raw.photos)
    ? raw.photos.flatMap((entry) => {
        const photo = record(entry);
        const url = text(photo?.url);
        return url ? [{ url, width: finite(photo?.width) }] : [];
      })
    : [];
  return {
    listingId: id,
    status: text(raw.status) ?? "other",
    statusLabel: text(raw.statusLabel),
    price: finite(raw.price),
    address: {
      full: text(address.full) ?? "",
      street: text(address.street),
      unit: text(address.unit),
      city: text(address.city),
      state: text(address.state),
      zip: text(address.zip),
    },
    lat: finite(raw.lat),
    lon: finite(raw.lon),
    beds: finite(raw.beds),
    baths: finite(raw.baths),
    bathsText: text(raw.bathsText),
    sqft: finite(raw.sqft),
    lotSqft: finite(raw.lotSqft),
    yearBuilt: finite(raw.yearBuilt),
    propertyType: text(raw.propertyType),
    propertySubType: text(raw.propertySubType),
    daysOnMarket: finite(raw.daysOnMarket),
    listedAt: text(raw.listedAt),
    updatedAt: text(raw.updatedAt),
    remarks: text(raw.remarks),
    photos,
    photoCount: finite(raw.photoCount) ?? photos.length,
    mlsNumber: text(raw.mlsNumber),
    mlsBoardCode: text(raw.mlsBoardCode),
    addressSuppressed: raw.addressSuppressed === true,
  };
}
export async function searchAddress(query: string, signal?: AbortSignal): Promise<AddressSearchResult> {
  const clean = query.replace(/\s+/g, " ").trim();
  if (clean.length < 4) return { status: "ready", query: clean, candidates: [] };
  const key = clean.toLowerCase();
  const hit = cache.get(key);
  if (hit) return { status: "ready", query: clean, candidates: hit };
  try {
    const response = await fetch(`${PROPERTY_API}/api/mls/address-search`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ query: clean, size: 8 }),
      signal,
    });
    const body = record(await response.json().catch(() => null));
    if (!response.ok || !body) {
      const reason = text(body?.message) ?? `Address search answered HTTP ${response.status}.`;
      return { status: "unavailable", query: clean, reason };
    }
    if (body.available === false) return { status: "unavailable", query: clean, reason: text(body.reason) ?? "Address search is not configured." };
    const candidates = Array.isArray(body.listings) ? body.listings.map(candidate).filter((item): item is MlsCandidate => Boolean(item)) : [];
    cache.set(key, candidates);
    return { status: "ready", query: clean, candidates };
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    return { status: "unavailable", query: clean, reason: "Address search is temporarily unavailable." };
  }
}

function month(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", year: "numeric", timeZone: "UTC" }) : "";
}

function kindOf(item: MlsCandidate): number {
  const value = `${item.propertyType ?? ""} ${item.propertySubType ?? ""}`.toLowerCase();
  if (/condo|town|cooperative|apartment/.test(value)) return 1;
  if (/single|residential|manufactured/.test(value)) return 0;
  return 2;
}

export function canOpenCandidate(item: MlsCandidate): boolean {
  return item.lat !== null && item.lon !== null && item.price !== null;
}

export function candidateToRecord(item: MlsCandidate): PropertyRecord | null {
  if (!canOpenCandidate(item)) return null;
  const active = item.status === "active" || item.status === "pending";
  const detail: PropertyDetail = {
    fetchedAt: new Date().toISOString(),
    status: item.statusLabel ?? item.status,
    listingDate: item.listedAt,
    daysOnMarket: item.daysOnMarket,
    pricePerSqFt: item.price !== null && item.sqft ? item.price / item.sqft : null,
    baths: item.baths,
    bathsText: item.bathsText,
    yearBuilt: item.yearBuilt,
    lotSqft: item.lotSqft,
    hoaFee: null,
    propertyType: item.propertyType,
    propertySubType: item.propertySubType,
    remarks: item.remarks,
    photos: item.photos.map((photo) => photo.url),
    photoCount: item.photoCount,
    agent: null,
    schools: [],
    assessor: null,
  };
  return {
    id: `mls-search:${item.listingId}`,
    listingId: item.listingId,
    source: active ? "active-listing" : "closed-sale",
    status: active ? "for sale" : "sold",
    lon: item.lon!,
    lat: item.lat!,
    price: item.price!,
    sqft: item.sqft ?? 0,
    beds: item.beds ?? 0,
    kind: kindOf(item),
    address: item.addressSuppressed ? "" : item.address.full,
    when: month(item.listedAt),
    detail,
  };
}
