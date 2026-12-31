/**
 * The dataset's raw home tuples, turned into the records the panel speaks.
 *
 * A tuple is [lon, lat, price, sqft, kind, beds, monthsAgo, listingId, address] and carries nothing
 * else: no baths, no year built, no availability beyond the list it sits in. Closed sales and active
 * listings are normalised separately so a sale can never be read as "for sale". Nothing here invents
 * a record: an empty list stays empty, and a tuple with a blank listing id keeps `listingId: ""`.
 */

import type { PropertySource, PropertyRecord } from "./types";

/** One row of `sales` or `active`, exactly as the data file writes it (baths are optional). */
export type RawHome = [number, number, number, number, number, number, number, string, string, (number | null)?];

/** The part of a neighborhood this module reads. `Neighborhood` satisfies it. */
export type NeighborhoodLike = {
  market: { window: { to: string } };
  sales: RawHome[];
  active?: RawHome[] | null;
};

export const SALE_SOURCE: PropertySource = "closed-sale";
export const ACTIVE_SOURCE: PropertySource = "active-listing";

/**
 * "Apr 2026" for a home `monthsAgo` months before the end of the sales window ("2026-10").
 * Negative months (a listing made after the window closed) roll forward through the same date
 * arithmetic, which is what `active` rows carry.
 */
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function saleMonth(windowTo: string, monthsAgo: number): string {
  const [year, month] = windowTo.split("-").map(Number);
  if (!year || !month) return "";
  // Plain arithmetic instead of toLocaleString: it runs once per home and once per hover.
  const index = month - 1 - monthsAgo;
  return `${MONTH_SHORT[((index % 12) + 12) % 12]} ${year + Math.floor(index / 12)}`;
}

function toRecords(raw: RawHome[] | null | undefined, source: PropertySource, windowTo: string): PropertyRecord[] {
  if (!raw || raw.length === 0) return [];
  const status = source === SALE_SOURCE ? "sold" : "for sale";
  return raw.map((row, index) => {
    const [lon, lat, price, sqft, kind, beds, monthsAgo, listing, address] = row;
    return {
      id: `${source}:${index}`,
      listingId: typeof listing === "string" ? listing : "",
      source,
      status,
      lon,
      lat,
      price,
      sqft,
      beds,
      kind,
      address: typeof address === "string" ? address : "",
      when: saleMonth(windowTo, monthsAgo),
      detail: null,
    };
  });
}

/** The closed sales of a neighborhood, each marked `sold` with the month it closed. */
export function salesToRecords(neighborhood: NeighborhoodLike): PropertyRecord[] {
  return toRecords(neighborhood.sales, SALE_SOURCE, neighborhood.market.window.to);
}

/** The homes for sale right now. Empty when the feed has not run for this neighborhood. */
export function activeToRecords(neighborhood: NeighborhoodLike): PropertyRecord[] {
  return toRecords(neighborhood.active, ACTIVE_SOURCE, neighborhood.market.window.to);
}

/** `${source}:${index}` back to its parts, or null for anything else. */
export function parseRecordId(id: string): { source: PropertySource; index: number } | null {
  const at = id.indexOf(":");
  if (at <= 0) return null;
  const source = id.slice(0, at);
  if (source !== SALE_SOURCE && source !== ACTIVE_SOURCE) return null;
  const index = Number(id.slice(at + 1));
  if (!Number.isInteger(index) || index < 0) return null;
  return { source, index };
}

/** The record with this id, or null. Never synthesises one. */
export function findRecord(records: readonly PropertyRecord[], id: string): PropertyRecord | null {
  return records.find((record) => record.id === id) ?? null;
}
