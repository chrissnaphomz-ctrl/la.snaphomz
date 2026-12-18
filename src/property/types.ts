/**
 * One home, as the map knows it.
 *
 * The static build carries closed sales and (where the feed has run) active listings as tuples:
 * [lon, lat, price, sqft, kind, beds, monthsAgo, listingId, address]. That is everything the
 * dataset holds. Anything else — baths, year built, photos, remarks — arrives only from an
 * optional MLSDetail call, and is null until then. The panel drops a section it cannot fill
 * rather than inventing a value.
 */

export type PropertySource = "closed-sale" | "active-listing";

export type PropertyDetail = {
  fetchedAt: string;
  status: string | null;
  listingDate: string | null;
  daysOnMarket: number | null;
  pricePerSqFt: number | null;
  baths: number | null;
  bathsText: string | null;
  yearBuilt: number | null;
  lotSqft: number | null;
  hoaFee: number | null;
  propertyType: string | null;
  propertySubType: string | null;
  remarks: string | null;
  photos: string[];
  photoCount: number;
  agent: { name: string | null; phone: string | null; office: string | null } | null;
  schools: Array<{ kind: string; name: string; level: string | null }>;
  assessor: {
    assessedValue: number | null;
    lastSalePrice: number | null;
    lastSaleDate: string | null;
    floodZone: string | null;
  } | null;
};

export type PropertyRecord = {
  /** Stable within a neighborhood: `${source}:${index}`. */
  id: string;
  /** The MLS listing id the dataset carries, "" when unknown. */
  listingId: string;
  source: PropertySource;
  status: "sold" | "for sale";
  lon: number;
  lat: number;
  price: number;
  sqft: number;
  beds: number;
  /** 0 house, 1 condo, 2 other. */
  kind: number;
  address: string;
  /** "Apr 2026": the month it closed (sold) or was listed (for sale), "" when unknown. */
  when: string;
  detail: PropertyDetail | null;
};

/** What the detail endpoint is asked for, and what it may answer. */
export type DetailState =
  | { status: "idle" }
  | { status: "loading"; listingId: string }
  | { status: "ready"; listingId: string; detail: PropertyDetail }
  | { status: "unavailable"; listingId: string; reason: string };
