/**
 * Typed fixture builders for the unit tests.
 *
 * Everything here is synthetic and says so: names start with "Fixture", slugs with "fixture-",
 * and the numbers are round. The one exception is `loadDiscoveryIndex()`, which reads the real
 * generated file so the ranking tests can be anchored on data the app actually ships.
 *
 * A fixture exists to make one rule provable. It is never a claim about a real neighborhood.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { DiscoveryEntry, DiscoveryIndex, MarketDigest } from "../src/discovery/types";
import type { CameraPose, Filters } from "../src/interaction/types";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");
export const DISCOVERY_INDEX_PATH = path.join(REPO_ROOT, "cities", "la", "data", "discovery-index.json");
export const NEIGHBORHOOD_INDEX_PATH = path.join(REPO_ROOT, "cities", "la", "data", "index.json");

/** The real generated discovery index, parsed. Throws with the path when it is missing. */
export function loadDiscoveryIndex(): DiscoveryIndex {
  if (!fs.existsSync(DISCOVERY_INDEX_PATH)) {
    throw new Error(`Missing ${DISCOVERY_INDEX_PATH}. Run "npm run data:discovery" first.`);
  }
  return JSON.parse(fs.readFileSync(DISCOVERY_INDEX_PATH, "utf-8")) as DiscoveryIndex;
}

/** The real neighborhood list the story app loads (cities/<city>/data/index.json). */
export function loadNeighborhoodIndex(): Array<{ slug: string; name: string; region: string; center: [number, number]; medianPrice: number; sales: number }> {
  return JSON.parse(fs.readFileSync(NEIGHBORHOOD_INDEX_PATH, "utf-8"));
}

export function makeDigest(overrides: Partial<MarketDigest> = {}): MarketDigest {
  return {
    count: 40,
    medianPrice: 1_000_000,
    p25Price: 800_000,
    p75Price: 1_300_000,
    medianPpsf: 700,
    medianSqft: 1_400,
    medianDom: 45,
    medianSaleToList: 0.98,
    shareOverList: 0.2,
    medianYearBuilt: 1975,
    ...overrides,
  };
}

export type EntryOverrides = Omit<
  Partial<DiscoveryEntry>,
  "market" | "inventory" | "amenities" | "noise" | "walkability"
> & {
  market?: Partial<DiscoveryEntry["market"]>;
  inventory?: Partial<DiscoveryEntry["inventory"]>;
  amenities?: DiscoveryEntry["amenities"];
  noise?: DiscoveryEntry["noise"];
  walkability?: DiscoveryEntry["walkability"];
};

/**
 * A complete, valid DiscoveryEntry with every field present, so a test only states the fields it
 * cares about. Nulls stay null: the base entry has no active-listing feed so null-safety can be
 * tested even though the shipped data currently has complete coverage.
 */
export function makeEntry(overrides: EntryOverrides = {}): DiscoveryEntry {
  const base: DiscoveryEntry = {
    slug: "fixture-bay",
    name: "Fixture Bay",
    region: "Fixture Region",
    tagline: "A synthetic area used only by tests.",
    center: [-118.47, 33.99],
    bounds: [
      [-118.5, 33.96],
      [-118.44, 34.02],
    ],
    zips: ["90291"],
    builtAt: "2026-10-24",
    market: {
      window: { from: "2025-10-15", to: "2026-10-08" },
      daysSinceLatest: 15,
      all: makeDigest({ count: 120, medianPrice: 2_000_000 }),
      houses: makeDigest({ count: 80, medianPrice: 2_400_000 }),
      condos: makeDigest({ count: 40, medianPrice: 1_200_000 }),
      rentals: { count: 30, medianRent: 3_400 },
      trend: { label: "Fixture trend", change5y: 0.2, change10y: 0.5, latestYear: 2026 },
      paymentAtMedian: { rate: 0.065, down: 0.2, monthly: 8_400, week: "2026-10-08" },
    },
    inventory: { closedSales: 120, activeListings: null, activeCoverage: "unknown" },
    amenities: {
      counts: { grocery: 3, park: 2, rail: 1, beach: 1, cafe: 9, hospital: 2, pharmacy: 5 },
      shareNearGrocery800m: 0.7,
      shareNearPark400m: 0.6,
      shareNearRail800m: 0.2,
      shareNearCafe400m: 0.5,
      shareNearBeach1600m: 0.4,
      source: "fixture",
    },
    commute: [{ to: "downtown", label: "Downtown", kind: "core", minutes: 30, km: 20 }],
    hazards: null,
    noise: { medianDb: 48, shareQuiet: 0.7, shareLoud: 0.05, source: "fixture" },
    walkability: { medianAtHomes: 15, shareWalkable: 0.8, source: "fixture" },
    census: null,
    schools: null,
    permits: null,
    sources: {},
  };

  const { market, inventory, ...rest } = overrides;
  return {
    ...base,
    ...rest,
    market: { ...base.market, ...market },
    inventory: { ...base.inventory, ...inventory },
  };
}

/** Filters with the defaults the app starts from, so a test states only what it changes. */
export function makeFilters(overrides: Partial<Filters> = {}): Filters {
  return { query: "", budgetMax: null, homeType: "any", lifestyle: [], ...overrides };
}

/** A camera pose that is easy to compare by eye in a failure message. */
export function makePose(overrides: Partial<CameraPose> = {}): CameraPose {
  return { center: [-118.47, 33.99], zoom: 14.5, pitch: 45, bearing: 10, ...overrides };
}
