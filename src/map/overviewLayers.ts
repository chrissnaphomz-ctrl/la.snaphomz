import type { FeatureCollection, Polygon } from "geojson";
import type { FilterSpecification } from "maplibre-gl";
import type { DiscoveryEntry } from "../discovery/types";
import { money } from "../lib/format";

/**
 * Pure helpers behind the overview map's price heatmap: the area rectangles, the sequential price
 * ramp shared by the fills and the legend, and the pill label text. Kept free of MapLibre and the
 * DOM so every rule can be unit tested in node.
 */

/**
 * Sequential ramp, low → high: deep blue, teal and the brand lime. Luminance rises at every stop so
 * the order reads on the dark satellite base without relying on hue alone.
 */
export const RAMP = ["#1e3a8a", "#155e75", "#0d9488", "#65a30d", "#dcf763"] as const;

/** Neutral slate for an area whose value is unknown. It is never plotted at the bottom of the ramp. */
export const NO_DATA_FILL = "rgba(100, 116, 139, 0.42)";

export type AreaProperties = {
  slug: string;
  name: string;
  /** Omitted (not null, not zero) when the area has no median price. */
  price?: number;
};

export type AreaCollection = FeatureCollection<Polygon, AreaProperties>;

/** A marker's accent: lime when it passes every filter with verified data, neutral slate otherwise. */
export type PillTone = "verified" | "neutral";

/** Median sale price across all home types, or null when unknown. A zero price is treated as unknown. */
export function areaPrice(entry: DiscoveryEntry): number | null {
  const value = entry.market?.all?.medianPrice;
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * One polygon per area from its `bounds`: the rectangle the discovery data was gathered over.
 * These are approximate data bounds, not city limits. A malformed rectangle is skipped rather
 * than drawn wrong, and a missing price is left off the feature instead of being written as 0.
 */
export function areaFeatureCollection(entries: DiscoveryEntry[]): AreaCollection {
  const features: AreaCollection["features"] = [];
  for (const entry of entries) {
    const bounds = entry.bounds;
    if (!Array.isArray(bounds) || bounds.length !== 2) continue;
    const [[west, south], [east, north]] = bounds;
    if (![west, south, east, north].every((n) => typeof n === "number" && Number.isFinite(n))) continue;
    if (east <= west || north <= south) continue;
    const price = areaPrice(entry);
    features.push({
      type: "Feature",
      properties: {
        slug: entry.slug,
        name: entry.name,
        ...(price !== null ? { price } : {}),
      },
      geometry: {
        type: "Polygon",
        coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Lowest and highest median price, ignoring unknowns; null when no area has a price. */
export function scaleDomain(entries: DiscoveryEntry[]): [number, number] | null {
  let low = Infinity;
  let high = -Infinity;
  for (const entry of entries) {
    const value = areaPrice(entry);
    if (value === null) continue;
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return low === Infinity ? null : [low, high];
}

function hex(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0");
}

/** The ramp colour at position t (0 = low end, 1 = high end), interpolated between stops. */
export function sequentialColor(t: number): string {
  const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const span = (RAMP.length - 1) * clamped;
  const index = Math.min(RAMP.length - 2, Math.floor(span));
  const local = span - index;
  const from = RAMP[index];
  const to = RAMP[index + 1];
  const mix = (offset: number) => parseInt(from.slice(offset, offset + 2), 16) * (1 - local) + parseInt(to.slice(offset, offset + 2), 16) * local;
  return `#${hex(mix(1))}${hex(mix(3))}${hex(mix(5))}`;
}

/** CSS gradient for the legend bar; the same stops the map fill interpolates. */
export function rampGradient(): string {
  const stops = RAMP.map((color, i) => `${color} ${Math.round((i / (RAMP.length - 1)) * 100)}%`);
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

/**
 * MapLibre fill-colour expression for the price heatmap. Features without a price (unknown) take
 * the neutral no-data slate; priced ones interpolate along the ramp between the domain's low and
 * high. A flat or empty domain has no gradient, so priced areas get the mid colour.
 */
export function fillColorExpression(domain: [number, number] | null): unknown[] {
  const has = ["has", "price"];
  if (!domain || !(domain[1] > domain[0])) return ["case", has, sequentialColor(0.5), NO_DATA_FILL];
  const [low, high] = domain;
  const stops: Array<number | string> = [];
  RAMP.forEach((color, i) => {
    stops.push(low + ((high - low) * i) / (RAMP.length - 1), color);
  });
  return ["case", ["!", has], NO_DATA_FILL, ["interpolate", ["linear"], ["number", ["get", "price"], low], ...stops]];
}

/** Splits a marker label into the name and the formatted price ("$1.8M"), or no price when unknown. */
export function pillParts(name: string, price: number | null | undefined): { name: string; price: string | null } {
  return { name, price: price != null && Number.isFinite(price) && price > 0 ? money(price) : null };
}

/**
 * The pill's text: "Santa Monica · $1.8M". A missing price is simply left out; the map never
 * writes "incomplete" or a zero in its place.
 */
export function pillLabel(name: string, price: number | null | undefined): string {
  const parts = pillParts(name, price);
  return parts.price ? `${parts.name} · ${parts.price}` : parts.name;
}

/** Markers that pass every filter (verified) wear the lime accent; partial data wears neutral slate. */
export function pillTone(marker: { verified?: boolean } | null | undefined): PillTone {
  return marker && marker.verified === false ? "neutral" : "verified";
}

/**
 * Filters for the two pill layers. Only areas that pass the filters get a pill, and the focused
 * area moves out of the base layer into the highlight layer so its larger, glowing image draws on
 * top of the others. A focus on a filtered-out area is ignored.
 */
export function pillLayerFilters(focused: string | null, visible: readonly string[]): { base: FilterSpecification; focus: FilterSpecification } {
  const focus = focused && visible.includes(focused) ? focused : "";
  return {
    base: ["all", ["in", ["get", "slug"], ["literal", [...visible]]], ["!=", ["get", "slug"], focus]] as FilterSpecification,
    focus: ["==", ["get", "slug"], focus] as FilterSpecification,
  };
}

/** Legend heading, stated with its unit so the ramp is never ambiguous. */
export const PRICE_TITLE = "Median sale price";
