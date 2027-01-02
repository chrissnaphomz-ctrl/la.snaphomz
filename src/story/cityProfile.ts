/**
 * Shapes the city deep-dive hero (CityProfile.tsx) from a town's own neighborhood file and its
 * matching discovery-index entry. Kept a pure function so the honesty rules can be tested without
 * a browser: a figure appears only when the data actually carries it, and a missing value is
 * omitted, never printed as 0 and never guessed.
 *
 * Two things the audit asked for are deliberately absent because the dataset has them nowhere:
 *   - Drive times to Century City, Culver City and Burbank. A discovery `commute` list holds only
 *     the Downtown LA leg (`kind: "core"`), LAX (`kind: "airport"`) and a nearby pier
 *     (`kind: "beach"`). Those legs are shown, under the destinations' own names; the other hubs
 *     are not invented.
 *   - School ratings. Schools are a directory count (`schools[].public` in the town file, the same
 *     number as the discovery entry's `schools.publicCount`); no rating field exists, so the count
 *     is shown and its note says so.
 */

import { money, monthName } from "../lib/format";
import type { DiscoveryEntry } from "../discovery/types";
import type { Neighborhood } from "../types";

/** One labelled figure: a small kicker above a value, with an optional plain-language note. */
export type CityFigure = { id: string; label: string; value: string; note?: string };

/** One drive-time leg kept from the discovery index. */
export type CityDrive = { id: string; name: string; minutes: number; km: number | null };

export type CityProfileModel = {
  name: string;
  facts: CityFigure[];
  evidence: CityFigure[];
  commute: CityDrive[];
  /** Where the evidence figures come from, one line; null when no evidence figure is shown. */
  evidenceSource: string | null;
  /** The discovery index is the source of the drive times; null when no leg is shown. */
  commuteSource: string | null;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A share as a whole percentage, the same rounding the story's own stats use. */
const sharePercent = (value: number) => `${Math.round(value * 100)}%`;

/** "Oct 2025 – Oct 2026" from a market window's ISO dates, or null when either end is not a real month. */
export function marketWindowLabel(window: { from?: string; to?: string } | null | undefined): string | null {
  const from = window?.from ?? "";
  const to = window?.to ?? "";
  const month = (iso: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])/.test(iso)) return null;
    const label = monthName(iso.slice(0, 7));
    return label && !/NaN/.test(label) ? label : null;
  };
  const a = month(from);
  const b = month(to);
  return a && b ? `${a} – ${b}` : null;
}

type ShareKey = "shareNearGrocery800m" | "shareNearPark400m" | "shareNearBeach1600m";

/**
 * A share of homes from the town file, falling back to the discovery entry's copy of the same
 * number when the town file has no places block. Both are the same measurement; null stays null.
 */
function shareOfHomes(data: Neighborhood, entry: DiscoveryEntry | null, key: ShareKey): number | null {
  const own = data.pois?.stats?.[key];
  if (finite(own)) return own;
  const indexed = entry?.amenities?.[key];
  return finite(indexed) ? indexed : null;
}

export function buildCityProfile(data: Neighborhood, entry: DiscoveryEntry | null): CityProfileModel {
  const facts: CityFigure[] = [];

  if (data.region) facts.push({ id: "region", label: "Sub-region", value: data.region });

  const all = data.market?.all;
  if (finite(all?.medianPrice) && all.medianPrice > 0) {
    facts.push({ id: "median", label: "Median sale price", value: money(all.medianPrice), note: "last 12 months" });
  }
  if (finite(all?.count) && all.count >= 0) {
    const window = marketWindowLabel(data.market?.window);
    facts.push({
      id: "sales",
      label: "Closed sales · last 12 months",
      value: all.count.toLocaleString("en-US"),
      ...(window ? { note: window } : {}),
    });
  }

  const evidence: CityFigure[] = [];
  const evidenceParts: string[] = [];

  // Walkability: the median block-group score at the homes (1 to 20), from the town file, with the
  // discovery entry's copy as fallback. The share of homes in walkable blocks is shown only when it
  // was measured.
  const walkOwn = data.walkability;
  const walkIndexed = entry?.walkability ?? null;
  const walkMedian = finite(walkOwn?.medianAtHomes) ? walkOwn.medianAtHomes : finite(walkIndexed?.medianAtHomes) ? walkIndexed.medianAtHomes : null;
  const walkShare = finite(walkOwn?.shareWalkable) ? walkOwn.shareWalkable : finite(walkIndexed?.shareWalkable) ? walkIndexed.shareWalkable : null;
  if (walkMedian != null) {
    evidence.push({
      id: "walkability",
      label: "Walkability at homes",
      value: `${walkMedian.toFixed(1)} / 20`,
      ...(walkShare != null ? { note: `${sharePercent(walkShare)} in walkable blocks` } : {}),
    });
    const source = walkOwn?.source ?? walkIndexed?.source ?? null;
    if (source) evidenceParts.push(`Walkability: ${source}`);
  }

  const park = shareOfHomes(data, entry, "shareNearPark400m");
  const grocery = shareOfHomes(data, entry, "shareNearGrocery800m");
  const beach = shareOfHomes(data, entry, "shareNearBeach1600m");
  if (park != null) evidence.push({ id: "park", label: "Near a park", value: sharePercent(park), note: "homes within a 5-min walk" });
  if (grocery != null) evidence.push({ id: "grocery", label: "Near a grocery", value: sharePercent(grocery), note: "homes within a 10-min walk" });
  // An inland town records no beach share at all (null); the beach figure is left out, not shown as 0.
  if (beach != null) evidence.push({ id: "beach", label: "Near the beach", value: sharePercent(beach), note: "homes within a mile" });
  if (park != null || grocery != null || beach != null) {
    const source = data.pois?.source ?? entry?.amenities?.source ?? null;
    if (source) evidenceParts.push(`Places: ${source}`);
  }

  // Public schools: counted from the town file's school directory; the discovery entry keeps the
  // same number, used only when the town file lists no schools at all.
  const schools = Array.isArray(data.schools) ? data.schools : [];
  const publicCount = schools.length > 0
    ? schools.filter((school) => school.public).length
    : finite(entry?.schools?.publicCount) ? entry!.schools!.publicCount : null;
  if (publicCount != null) {
    evidence.push({ id: "schools", label: "Public schools", value: publicCount.toLocaleString("en-US"), note: "no ratings in the data" });
    const source = data.sources?.schools ?? null;
    if (source) evidenceParts.push(`Schools: ${source}`);
  }

  // Drive times: every discovery-index leg that carries a destination and a measured time, under
  // the destination's full name ("Downtown LA", "LAX", the pier). A leg without one is skipped.
  const commute: CityDrive[] = [];
  for (const [index, leg] of (entry?.commute ?? []).entries()) {
    const name = (leg.to ?? leg.label ?? "").trim();
    if (!name || !finite(leg.minutes) || leg.minutes <= 0) continue;
    commute.push({
      id: `${leg.kind ?? "leg"}-${index}-${name}`,
      name,
      minutes: Math.round(leg.minutes),
      km: finite(leg.km) && leg.km > 0 ? leg.km : null,
    });
  }
  const routesSource = entry?.sources?.routes ?? data.sources?.routes ?? null;
  const commuteSource = commute.length === 0
    ? null
    : routesSource
      ? `Discovery index estimate · ${routesSource}`
      : "Discovery index estimate · driving, without traffic";

  return {
    name: data.name,
    facts,
    evidence,
    commute,
    evidenceSource: evidenceParts.length > 0 ? evidenceParts.join(" · ") : null,
    commuteSource,
  };
}
