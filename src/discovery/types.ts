/**
 * The shape of cities/<city>/data/discovery-index.json (scripts/build_discovery_index.py).
 *
 * Every field that the source neighborhood file did not carry is null. A null is "unknown",
 * never zero: `inventory.activeListings === null` means the active feed has never run for that
 * area, not that nothing is for sale there.
 */

export type MarketDigest = {
  count: number | null;
  medianPrice: number | null;
  p25Price: number | null;
  p75Price: number | null;
  medianPpsf: number | null;
  medianSqft: number | null;
  medianDom: number | null;
  medianSaleToList: number | null;
  shareOverList: number | null;
  medianYearBuilt: number | null;
};

export type DiscoveryEntry = {
  slug: string;
  name: string;
  region: string | null;
  tagline: string | null;
  center: [number, number];
  bounds: [[number, number], [number, number]];
  zips: string[];
  builtAt: string | null;
  market: {
    window: { from: string; to: string } | null;
    daysSinceLatest: number | null;
    all: MarketDigest | null;
    houses: MarketDigest | null;
    condos: MarketDigest | null;
    rentals: { count: number | null; medianRent: number | null } | null;
    trend: { label: string | null; change5y: number | null; change10y: number | null; latestYear: number | null } | null;
    paymentAtMedian: { rate: number | null; down: number | null; monthly: number | null; week: string | null } | null;
  };
  inventory: {
    closedSales: number;
    /** null when the area has no active-listing feed yet. */
    activeListings: number | null;
    activeCoverage: "complete" | "unknown";
  };
  amenities: {
    counts: Record<string, number | null>;
    shareNearGrocery800m: number | null;
    shareNearPark400m: number | null;
    shareNearRail800m: number | null;
    shareNearCafe400m: number | null;
    shareNearBeach1600m: number | null;
    source: string | null;
  } | null;
  commute: Array<{ to: string | null; label: string | null; kind: string | null; minutes: number | null; km: number | null }> | null;
  hazards: {
    layers: Record<string, boolean>;
    stats: Record<string, number | null>;
    sources: Record<string, string>;
  } | null;
  noise: { medianDb: number | null; shareQuiet: number | null; shareLoud: number | null; source: string | null } | null;
  walkability: { medianAtHomes: number | null; shareWalkable: number | null; source: string | null } | null;
  census: {
    population: number | null;
    medianIncome: number | null;
    ownerShare: number | null;
    medianAge: number | null;
    medianHomeValue: number | null;
    medianGrossRent: number | null;
    source: string | null;
  } | null;
  schools: { publicCount: number } | null;
  permits: { count12m: number | null; adu: number | null; source: string | null } | null;
  sources: Record<string, string>;
};

export type DiscoveryIndex = {
  city: string;
  generatedAt: string;
  count: number;
  entries: DiscoveryEntry[];
};
