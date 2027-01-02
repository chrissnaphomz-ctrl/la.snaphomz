/**
 * Deterministic neighborhood ranking.
 *
 * Rules, in order:
 *   1. Hard constraints are applied first, and only where the data can actually answer them.
 *   2. A neighborhood whose data cannot answer a constraint is kept, but marked `unknown` for
 *      that constraint and shown separately from a confident match. It is never silently dropped
 *      and never presented as a match.
 *   3. Every explicitly selected lifestyle criterion is a real filter. A measured miss is
 *      removed; missing evidence stays visible in the incomplete group instead of being guessed.
 *
 * Nothing here reads demographics, school performance, or any proxy for who lives somewhere.
 * A missing value is null and stays null; it is never coerced to zero.
 */

import type { DiscoveryEntry, MarketDigest } from "./types";
import type { Filters, HomeTypeFilter, LifestyleId } from "../interaction/types";

export type CriterionState = "met" | "missed" | "unknown";

export type Criterion = {
  id: string;
  label: string;
  state: CriterionState;
  /** The figure the judgement was made on, already formatted for display. */
  evidence: string | null;
  /** Where that figure came from, for the "why" line. */
  source: string | null;
};

export type Match = {
  entry: DiscoveryEntry;
  criteria: Criterion[];
  /** True when every hard constraint is met with known data. */
  confident: boolean;
  /** True when at least one hard constraint could not be evaluated. */
  hasUnknown: boolean;
  /** Higher is better; only meaningful between matches with the same confident flag. */
  score: number;
  /** The median the budget was judged against, for the explanation line. */
  judgedAgainst: { label: string; median: number | null } | null;
};

const LIFESTYLES: Array<{ id: LifestyleId; label: string; test: (entry: DiscoveryEntry) => CriterionState | null; evidence: (entry: DiscoveryEntry) => string | null }> = [
  {
    id: "walkable",
    label: "Walkable",
    test: (entry) => {
      const value = entry.walkability?.medianAtHomes;
      if (value == null) return null;
      return value >= 12 ? "met" : "missed";
    },
    evidence: (entry) => {
      const value = entry.walkability?.medianAtHomes;
      return value == null ? null : `${value.toFixed(1)} / 20 walkability`;
    },
  },
  {
    id: "coastal",
    label: "Coastal access",
    test: (entry) => {
      const share = entry.amenities?.shareNearBeach1600m;
      if (share == null) return null;
      // The measured share is the only evidence that answers "near the beach". A raw count of beach
      // points is not a substitute: Mar Vista carries one beach point and 0% of its homes inside a
      // mile, and counting the point alone would have called that coastal. When the share is absent
      // the answer is unknown, not a guess from the count.
      return share >= 0.25 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearBeach1600m;
      if (share == null) return null;
      return `${Math.round(share * 100)}% of homes within a mile of the beach`;
    },
  },
  {
    id: "transit",
    label: "Public transportation",
    test: (entry) => {
      const share = entry.amenities?.shareNearRail800m;
      if (share == null) return null;
      return share >= 0.1 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearRail800m;
      const stations = entry.amenities?.counts.rail;
      if (share == null) return stations ? `${stations} rail stations` : null;
      return `${Math.round(share * 100)}% of homes within a 10-minute walk of rail`;
    },
  },
  {
    id: "quiet",
    label: "Neighborhood quietness",
    test: (entry) => {
      const loud = entry.noise?.shareLoud;
      const quiet = entry.noise?.shareQuiet;
      if (loud == null && quiet == null) return null;
      return (loud ?? 1) <= 0.1 || (quiet ?? 0) >= 0.6 ? "met" : "missed";
    },
    evidence: (entry) => {
      const quiet = entry.noise?.shareQuiet;
      return quiet == null ? null : `${Math.round(quiet * 100)}% of homes under 50 dB`;
    },
  },
  {
    id: "parks",
    label: "Parks nearby",
    test: (entry) => {
      const share = entry.amenities?.shareNearPark400m;
      if (share == null) return null;
      return share >= 0.5 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearPark400m;
      return share == null ? null : `${Math.round(share * 100)}% of homes within 5 minutes of a park`;
    },
  },
  {
    id: "grocery",
    label: "Groceries nearby",
    test: (entry) => {
      const share = entry.amenities?.shareNearGrocery800m;
      if (share == null) return null;
      return share >= 0.6 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearGrocery800m;
      return share == null ? null : `${Math.round(share * 100)}% of homes within a 10-minute walk of a grocery store`;
    },
  },
  {
    id: "city-access",
    label: "City access",
    test: (entry) => {
      const core = entry.commute?.find((trip) => trip.kind === "core" || trip.label === "Downtown");
      const minutes = core?.minutes;
      if (minutes == null) return null;
      return minutes <= 35 ? "met" : "missed";
    },
    evidence: (entry) => {
      const core = entry.commute?.find((trip) => trip.kind === "core" || trip.label === "Downtown");
      return core?.minutes == null ? null : `${core.minutes} min to ${core.to ?? "Downtown LA"}`;
    },
  },
  {
    id: "jobs",
    label: "Employment hubs",
    test: (entry) => {
      // The nearest place the data carries a commute to, whatever it is: the area's reach to work.
      const minutes = (entry.commute ?? []).map((trip) => trip.minutes).filter((value): value is number => value != null);
      if (minutes.length === 0) return null;
      return Math.min(...minutes) <= 20 ? "met" : "missed";
    },
    evidence: (entry) => {
      const nearest = [...(entry.commute ?? [])].filter((trip) => trip.minutes != null).sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0))[0];
      return nearest == null ? null : `${nearest.minutes} min to ${nearest.label ?? nearest.to ?? "the nearest hub"}`;
    },
  },
  {
    id: "shopping",
    label: "Shopping access",
    test: (entry) => {
      const share = entry.amenities?.shareNearGrocery800m;
      if (share == null) return null;
      return share >= 0.6 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearGrocery800m;
      const count = entry.amenities?.counts.grocery;
      if (share == null) return count != null ? `${count} grocery stores` : null;
      return `${Math.round(share * 100)}% within 10 minutes of a grocery`;
    },
  },
  {
    id: "dining",
    label: "Dining & cafés",
    test: (entry) => {
      const share = entry.amenities?.shareNearCafe400m;
      if (share == null) return null;
      return share >= 0.3 ? "met" : "missed";
    },
    evidence: (entry) => {
      const share = entry.amenities?.shareNearCafe400m;
      const cafes = entry.amenities?.counts.cafe;
      if (share == null) return cafes != null ? `${cafes} cafés` : null;
      return `${Math.round(share * 100)}% within 5 minutes of a café · ${cafes ?? 0} cafés`;
    },
  },
  {
    id: "services",
    label: "Essential services",
    test: (entry) => {
      const hospital = entry.amenities?.counts.hospital;
      const pharmacy = entry.amenities?.counts.pharmacy;
      if (hospital == null && pharmacy == null) return null;
      return (hospital ?? 0) > 0 && (pharmacy ?? 0) > 0 ? "met" : "missed";
    },
    evidence: (entry) => {
      const hospital = entry.amenities?.counts.hospital;
      const pharmacy = entry.amenities?.counts.pharmacy;
      if (hospital == null && pharmacy == null) return null;
      return `${pharmacy ?? 0} pharmacies · ${hospital ?? 0} hospitals`;
    },
  },
];

/** The digest a home-type filter should be judged against, and its label. */
export function digestFor(entry: DiscoveryEntry, homeType: HomeTypeFilter): { digest: MarketDigest | null; label: string } {
  if (homeType === "condo") return { digest: entry.market.condos, label: "condo median" };
  if (homeType === "house") return { digest: entry.market.houses, label: "house median" };
  return { digest: entry.market.all, label: "median sale price" };
}

const money = (value: number): string => {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 2).replace(/\.?0+$/, "")}M`;
  return `$${Math.round(value / 1000)}K`;
};

export function matchesQuery(entry: DiscoveryEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [entry.name, entry.region ?? "", entry.tagline ?? "", ...entry.zips].join(" ").toLowerCase();
  return needle.split(/\s+/).every((word) => haystack.includes(word));
}

export type Judgement = {
  criteria: Criterion[];
  /** True when every hard constraint is met with known data. */
  confident: boolean;
  /** True when at least one hard constraint could not be evaluated. */
  hasUnknown: boolean;
};

/**
 * Judge one entry against the filters: the criteria it is scored on, whether it is a confident
 * match, and whether any constraint could not be evaluated. Exported so the comparison table can
 * report each area's state for the reader's selected filters through the same rules as the list.
 */
export function judge(entry: DiscoveryEntry, filters: Filters): Judgement {
  const criteria: Criterion[] = [];
  let confident = true;
  let hasUnknown = false;

  // Hard constraint 1: budget, judged against the home type the reader asked about.
  if (filters.budgetMax != null) {
    const { digest, label } = digestFor(entry, filters.homeType);
    const median = digest?.medianPrice ?? null;
    if (median == null) {
      hasUnknown = true;
      criteria.push({
        id: "budget",
        label: `Under ${money(filters.budgetMax)}`,
        state: "unknown",
        evidence: filters.homeType === "any" ? "No median sale price in this area's data" : `No ${filters.homeType} median in this area's data`,
        source: null,
      });
    } else {
      // Never exclude on the overall median when a type-specific one exists: a condo search is
      // judged on condos, which is why digestFor picks the type first.
      const met = median <= filters.budgetMax;
      if (!met) confident = false;
      criteria.push({
        id: "budget",
        label: `Under ${money(filters.budgetMax)}`,
        state: met ? "met" : "missed",
        evidence: `${money(median)} ${label}`,
        source: entry.market.window ? `closed sales, ${entry.market.window.from} to ${entry.market.window.to}` : null,
      });
    }
  }

  // Hard constraint 2: home type must exist in the data at all.
  if (filters.homeType !== "any") {
    const digest = filters.homeType === "condo" ? entry.market.condos : entry.market.houses;
    if (digest == null || (digest.count ?? 0) === 0) {
      hasUnknown = true;
      criteria.push({
        id: "type",
        label: filters.homeType === "condo" ? "Condos sold here" : "Houses sold here",
        state: "unknown",
        evidence: "No sales of this type in the last year's data",
        source: null,
      });
    } else {
      criteria.push({
        id: "type",
        label: filters.homeType === "condo" ? "Condos sold here" : "Houses sold here",
        state: "met",
        evidence: `${digest.count} sold, median ${digest.medianPrice != null ? money(digest.medianPrice) : "—"}`,
        source: null,
      });
    }
  }

  // Hard constraint 3: each selected lifestyle chip must pass where the data can answer it.
  // Unknown data is kept in the incomplete group, but a measured miss is filtered out. This is
  // what makes the controls behave as filters instead of merely reshuffling unchanged results.
  for (const id of filters.lifestyle) {
    const lifestyle = LIFESTYLES.find((item) => item.id === id);
    if (!lifestyle) continue;
    const state = lifestyle.test(entry);
    if (state === null) {
      hasUnknown = true;
      criteria.push({ id: `lifestyle-${id}`, label: lifestyle.label, state: "unknown", evidence: "Not measured in this area's data", source: null });
    } else {
      criteria.push({ id: `lifestyle-${id}`, label: lifestyle.label, state, evidence: lifestyle.evidence(entry), source: null });
      if (state === "missed") confident = false;
    }
  }

  return { criteria, confident, hasUnknown };
}

/**
 * Rank every entry against the filters. Entries that fail a hard constraint are dropped; entries
 * whose data cannot answer one are kept and flagged, so the UI can show them apart.
 */
export function rank(entries: DiscoveryEntry[], filters: Filters): Match[] {
  const out: Match[] = [];
  for (const entry of entries) {
    if (!matchesQuery(entry, filters.query)) continue;
    const { criteria, confident, hasUnknown } = judge(entry, filters);
    if (!confident) continue;

    // Score: filters supported by evidence, then a mild preference for a deeper sample, then a
    // stable tiebreak. Measured misses have already been removed above.
    const met = criteria.filter((c) => c.state === "met").length;
    const unknown = criteria.filter((c) => c.state === "unknown").length;
    const sample = entry.market.all?.count ?? 0;
    const score = met * 1000 - unknown * 50 + Math.min(sample, 900) / 10;

    const { digest, label } = digestFor(entry, filters.homeType);
    out.push({
      entry,
      criteria,
      confident: !hasUnknown,
      hasUnknown,
      score,
      judgedAgainst: filters.budgetMax != null ? { label, median: digest?.medianPrice ?? null } : null,
    });
  }
  // Confident matches first, then by score, then alphabetically so the order never flickers.
  return out.sort((a, b) => Number(b.confident) - Number(a.confident) || b.score - a.score || a.entry.name.localeCompare(b.entry.name));
}

/** One line explaining the strongest piece of evidence, for a card or the comparison tray. */
export function headlineEvidence(match: Match): string | null {
  const met = match.criteria.find((c) => c.state === "met" && c.evidence);
  return met?.evidence ?? null;
}

/** The constraints a match could not evaluate, so the UI can say so plainly. */
export function unknownCriteria(match: Match): Criterion[] {
  return match.criteria.filter((c) => c.state === "unknown");
}
