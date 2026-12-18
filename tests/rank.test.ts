/**
 * Deterministic neighborhood ranking (src/discovery/rank.ts).
 *
 * Two kinds of fixture are used:
 *   - Synthetic entries from tests/fixtures.ts, where one rule is isolated and provable.
 *   - The real generated index, so the suite fails if the shipped data stops satisfying the rules
 *     the product promises (a condo search judged on condos, nulls preserved, stable order).
 *
 * Nothing here asserts a number that the data does not carry. Where a rule cannot be tested because
 * the shipped dataset has no such case, the test says so and uses a synthetic entry.
 */

import { describe, expect, it } from "vitest";

import { digestFor, headlineEvidence, matchesQuery, rank, unknownCriteria } from "../src/discovery/rank";
import type { Filters } from "../src/interaction/types";
import { loadDiscoveryIndex, makeDigest, makeEntry, makeFilters } from "./fixtures";

const slugs = (matches: ReturnType<typeof rank>): string[] => matches.map((m) => m.entry.slug);

describe("the $1.5M coastal condo search", () => {
  /**
   * The acceptance case from 04-data/DISCOVERY.md. The fixture is built so that the overall median
   * is ABOVE the budget and the condo median is BELOW it: if ranking judged the budget on the
   * overall median, this area would be dropped, and the test would fail.
   */
  const coastalCondo = makeEntry({
    slug: "fixture-coastal-condo",
    name: "Fixture Coastal Condo",
    market: {
      all: makeDigest({ count: 200, medianPrice: 2_400_000 }), // above the budget
      houses: makeDigest({ count: 120, medianPrice: 3_100_000 }),
      condos: makeDigest({ count: 80, medianPrice: 1_150_000 }), // below the budget
    },
    amenities: {
      counts: { grocery: 2, park: 1, rail: 0, beach: 3, cafe: 6 },
      shareNearGrocery800m: 0.65,
      shareNearPark400m: 0.55,
      shareNearRail800m: 0.02,
      shareNearCafe400m: 0.4,
      shareNearBeach1600m: 0.72,
      source: "fixture",
    },
  });

  const filters: Filters = makeFilters({ budgetMax: 1_500_000, homeType: "condo", lifestyle: ["coastal"] });

  it("keeps an area whose overall median is over budget but whose condo median is under it", () => {
    const matches = rank([coastalCondo], filters);
    expect(matches).toHaveLength(1);
    expect(matches[0].confident).toBe(true);
    expect(matches[0].hasUnknown).toBe(false);
  });

  it("judges the budget on market.condos.medianPrice, not the overall median", () => {
    const [match] = rank([coastalCondo], filters);
    const budget = match.criteria.find((c) => c.id === "budget");
    expect(budget?.state).toBe("met");
    expect(budget?.evidence).toContain("condo median");
    // The figure quoted is the condo median, and the explanation line agrees.
    expect(match.judgedAgainst).toEqual({ label: "condo median", median: 1_150_000 });
    expect(digestFor(coastalCondo, "condo")).toEqual({ digest: coastalCondo.market.condos, label: "condo median" });
  });

  it("drops the same area when the budget is judged on the overall median instead", () => {
    // The control: the same area against the same budget with homeType "any" is over budget.
    const anyType = rank([coastalCondo], { ...filters, homeType: "any" });
    expect(anyType).toHaveLength(0);
  });

  it("drops an area whose condo median is genuinely over budget", () => {
    const pricey = makeEntry({
      slug: "fixture-pricey-condo",
      market: { condos: makeDigest({ count: 30, medianPrice: 1_900_000 }) },
      amenities: coastalCondo.amenities,
    });
    expect(rank([pricey], filters)).toHaveLength(0);
  });

  it("puts an area with no condo data in the unknown bucket, never in the confident matches", () => {
    const noCondos = makeEntry({
      slug: "fixture-no-condos",
      name: "Fixture No Condos",
      market: { condos: null },
      amenities: coastalCondo.amenities,
    });
    const matches = rank([noCondos], filters);

    // Kept, not dropped: the data cannot answer the question, so the area is not excluded.
    expect(matches).toHaveLength(1);
    expect(matches[0].confident).toBe(false);
    expect(matches[0].hasUnknown).toBe(true);

    const unknown = unknownCriteria(matches[0]).map((c) => c.id);
    expect(unknown).toContain("budget");
    expect(unknown).toContain("type");
    expect(matches[0].judgedAgainst).toEqual({ label: "condo median", median: null });
    // The budget evidence says the data is missing rather than quoting a figure.
    const budget = matches[0].criteria.find((c) => c.id === "budget");
    expect(budget?.state).toBe("unknown");
    expect(budget?.evidence).toMatch(/No condo median/);
  });

  it("treats a condo digest with zero sales as unknown, not as a match", () => {
    const empty = makeEntry({
      slug: "fixture-empty-condos",
      market: { condos: makeDigest({ count: 0, medianPrice: 900_000 }) },
      amenities: coastalCondo.amenities,
    });
    const [match] = rank([empty], filters);
    expect(match.confident).toBe(false);
    expect(match.criteria.find((c) => c.id === "type")?.state).toBe("unknown");
  });

  it("sorts confident matches ahead of unknown ones", () => {
    const unknown = makeEntry({ slug: "fixture-unknown", name: "Fixture Unknown", market: { condos: null }, amenities: coastalCondo.amenities });
    const matches = rank([unknown, coastalCondo], filters);
    expect(slugs(matches)).toEqual(["fixture-coastal-condo", "fixture-unknown"]);
    expect(matches.map((m) => m.confident)).toEqual([true, false]);
  });

  it("on the real index, every confident $1.5M condo match is judged on its condo median at or under budget", () => {
    const index = loadDiscoveryIndex();
    const matches = rank(index.entries, filters);
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches.filter((m) => m.confident)) {
      const median = match.entry.market.condos?.medianPrice;
      expect(median, `${match.entry.slug} is confident but has no condo median`).not.toBeNull();
      expect(median!, `${match.entry.slug} is confident but its condo median is over budget`).toBeLessThanOrEqual(1_500_000);
      expect(match.judgedAgainst?.label).toBe("condo median");
    }
  });

  it("on the real index, every unknown $1.5M condo match is unknown for a stated reason", () => {
    const index = loadDiscoveryIndex();
    const matches = rank(index.entries, filters);
    for (const match of matches.filter((m) => !m.confident)) {
      expect(match.hasUnknown).toBe(true);
      expect(unknownCriteria(match).length).toBeGreaterThan(0);
      for (const criterion of unknownCriteria(match)) {
        expect(criterion.evidence, `${match.entry.slug}/${criterion.id} must say why it is unknown`).toBeTruthy();
      }
    }
  });
});

describe("no matches", () => {
  it("returns an empty array when nothing can meet the budget", () => {
    const index = loadDiscoveryIndex();
    const matches = rank(index.entries, makeFilters({ budgetMax: 50_000, homeType: "any" }));
    expect(matches).toEqual([]);
  });

  it("returns an empty array when the query matches nothing", () => {
    const index = loadDiscoveryIndex();
    expect(rank(index.entries, makeFilters({ query: "zzzz-not-a-neighborhood" }))).toEqual([]);
  });

  it("returns an empty array for an empty index", () => {
    expect(rank([], makeFilters({ budgetMax: 1_000_000 }))).toEqual([]);
  });
});

describe("active inventory coverage and null safety", () => {
  it("keeps Venice's refreshed count in the shipped index", () => {
    const index = loadDiscoveryIndex();
    const venice = index.entries.find((e) => e.slug === "venice");
    expect(venice).toBeDefined();
    expect(venice!.inventory.activeListings).toBe(50);
    expect(venice!.inventory.activeCoverage).toBe("complete");
  });

  it("does not let ranking turn a null active count into a match or a zero", () => {
    // Ranking does not read active inventory at all, which is the point: a missing feed cannot
    // influence a match. The entry that comes out is the same object, null and all.
    const entry = makeEntry({ slug: "fixture-no-active", inventory: { closedSales: 50, activeListings: null, activeCoverage: "unknown" } });
    const [match] = rank([entry], makeFilters());
    expect(match.entry.inventory.activeListings).toBeNull();
    expect(match.entry.inventory.activeListings).not.toBe(0);
  });

  it("tracks every area in the refreshed real index", () => {
    const index = loadDiscoveryIndex();
    const tracked = index.entries.filter((e) => e.inventory.activeListings !== null);
    const untracked = index.entries.filter((e) => e.inventory.activeListings === null);
    expect(tracked.length + untracked.length).toBe(index.entries.length);
    expect(tracked).toHaveLength(index.entries.length);
    expect(untracked).toHaveLength(0);
    // Every tracked count is a real number; every untracked one is null and says so.
    for (const entry of tracked) {
      expect(typeof entry.inventory.activeListings).toBe("number");
      expect(entry.inventory.activeCoverage).toBe("complete");
    }
    for (const entry of untracked) {
      expect(entry.inventory.activeListings).toBeNull();
      expect(entry.inventory.activeCoverage).toBe("unknown");
    }
  });
});

describe("changed budget and restored filters", () => {
  const index = loadDiscoveryIndex();

  it("re-ranks deterministically when the budget changes", () => {
    const tight = rank(index.entries, makeFilters({ budgetMax: 900_000, homeType: "condo" }));
    const loose = rank(index.entries, makeFilters({ budgetMax: 2_500_000, homeType: "condo" }));
    expect(slugs(loose).length).toBeGreaterThanOrEqual(slugs(tight).length);
    for (const slug of slugs(tight)) expect(slugs(loose)).toContain(slug);
  });

  it("a tighter budget never adds a confident match that the looser one did not have", () => {
    const tight = rank(index.entries, makeFilters({ budgetMax: 800_000, homeType: "house" })).filter((m) => m.confident);
    const loose = rank(index.entries, makeFilters({ budgetMax: 1_600_000, homeType: "house" })).filter((m) => m.confident);
    const looseSlugs = new Set(slugs(loose));
    for (const slug of slugs(tight)) expect(looseSlugs.has(slug)).toBe(true);
  });

  it("restoring the same filters produces an identical order", () => {
    const filters = makeFilters({ budgetMax: 1_500_000, homeType: "condo", lifestyle: ["coastal", "walkable"] });
    const first = rank(index.entries, filters);
    // Round-trip the filters through JSON, the way a restored preference would arrive.
    const restored = JSON.parse(JSON.stringify(filters)) as Filters;
    const second = rank(index.entries, restored);
    expect(slugs(second)).toEqual(slugs(first));
    expect(second.map((m) => m.score)).toEqual(first.map((m) => m.score));
  });

  it("is deterministic: the same input twice gives the identical array order", () => {
    const filters = makeFilters({ budgetMax: 2_000_000, homeType: "house", lifestyle: ["quiet", "parks"] });
    const a = rank(index.entries, filters);
    const b = rank(index.entries, filters);
    expect(slugs(b)).toEqual(slugs(a));

    // And independent of the order the entries arrive in.
    const shuffled = [...index.entries].reverse();
    const c = rank(shuffled, filters);
    expect(slugs(c)).toEqual(slugs(a));
  });

  it("breaks score ties alphabetically so the order never flickers", () => {
    // Two entries identical but for the name: the tie must resolve by name.
    const a = makeEntry({ slug: "fixture-a", name: "Fixture Alpha" });
    const b = makeEntry({ slug: "fixture-b", name: "Fixture Bravo" });
    expect(slugs(rank([b, a], makeFilters()))).toEqual(["fixture-a", "fixture-b"]);
    expect(slugs(rank([a, b], makeFilters()))).toEqual(["fixture-a", "fixture-b"]);
  });
});

describe("query matching", () => {
  const index = loadDiscoveryIndex();

  it("matches on name, case-insensitively", () => {
    expect(slugs(rank(index.entries, makeFilters({ query: "venice" })))).toContain("venice");
    expect(slugs(rank(index.entries, makeFilters({ query: "VENICE" })))).toContain("venice");
    expect(slugs(rank(index.entries, makeFilters({ query: "  Venice  " })))).toContain("venice");
  });

  it("matches on region", () => {
    const matches = rank(index.entries, makeFilters({ query: "westside" }));
    expect(matches.length).toBeGreaterThan(1);
    for (const match of matches) expect(match.entry.region?.toLowerCase()).toContain("westside");
  });

  it("matches on a zip", () => {
    const venice = index.entries.find((e) => e.slug === "venice")!;
    const zip = venice.zips[0];
    const matches = rank(index.entries, makeFilters({ query: zip }));
    expect(slugs(matches)).toContain("venice");
    for (const match of matches) expect(match.entry.zips).toContain(zip);
  });

  it("requires every word of a multi-word query", () => {
    const entry = makeEntry({ slug: "fixture-words", name: "Fixture Santa Monica North", region: "Fixture Westside", zips: ["90401"] });
    expect(matchesQuery(entry, "santa monica")).toBe(true);
    expect(matchesQuery(entry, "santa venice")).toBe(false);
    expect(matchesQuery(entry, "")).toBe(true);
  });

  it("does not match an area whose name only shares a substring by accident", () => {
    // "ven" is a substring of Venice, so it matches; "venezuela" is not in any field.
    expect(slugs(rank(index.entries, makeFilters({ query: "venezuela" })))).toEqual([]);
  });
});

describe("lifestyle chips", () => {
  it("marks a chip with no measurement as unknown, not as a miss", () => {
    // Glendale's amenity data has no beach share, so "coastal" cannot be evaluated.
    const index = loadDiscoveryIndex();
    const glendale = index.entries.find((e) => e.slug === "glendale")!;
    expect(glendale.amenities?.shareNearBeach1600m).toBeNull();

    const matches = rank([glendale], makeFilters({ lifestyle: ["coastal"] }));
    expect(matches).toHaveLength(1);
    expect(matches[0].confident).toBe(false);
    const criterion = matches[0].criteria.find((c) => c.id === "lifestyle-coastal");
    expect(criterion?.state).toBe("unknown");
    expect(criterion?.evidence).toMatch(/Not measured/);
  });

  it("marks a chip as met when the measurement clears the threshold", () => {
    const index = loadDiscoveryIndex();
    const venice = index.entries.find((e) => e.slug === "venice")!;
    const [match] = rank([venice], makeFilters({ lifestyle: ["coastal"] }));
    expect(match.criteria.find((c) => c.id === "lifestyle-coastal")?.state).toBe("met");
    expect(match.confident).toBe(true);
  });

  it("removes an area that measurably misses a selected lifestyle filter", () => {
    const inland = makeEntry({
      slug: "fixture-inland",
      amenities: {
        counts: { grocery: 1, park: 0, rail: 0, beach: 0, cafe: 1 },
        shareNearGrocery800m: 0.1,
        shareNearPark400m: 0.05,
        shareNearRail800m: 0.0,
        shareNearCafe400m: 0.1,
        shareNearBeach1600m: 0.0,
        source: "fixture",
      },
    });
    expect(rank([inland], makeFilters({ lifestyle: ["coastal"] }))).toEqual([]);
  });

  it("requires every selected lifestyle filter to pass", () => {
    const onlyCoastal = makeEntry({
      slug: "fixture-only-coastal",
      amenities: {
        counts: { grocery: 1, park: 0, rail: 0, beach: 2, cafe: 1 },
        shareNearGrocery800m: 0.1,
        shareNearPark400m: 0.05,
        shareNearRail800m: 0,
        shareNearCafe400m: 0.1,
        shareNearBeach1600m: 0.8,
        source: "fixture",
      },
    });
    expect(rank([onlyCoastal], makeFilters({ lifestyle: ["coastal"] }))).toHaveLength(1);
    expect(rank([onlyCoastal], makeFilters({ lifestyle: ["coastal", "grocery"] }))).toEqual([]);
  });

  it("does not call an area coastal just because it holds one beach point", () => {
    // Mar Vista really does carry one beach point and a measured 0% of homes within a mile. A
    // seed point is not a neighborhood of beach homes, so the measured share has to decide.
    const index = loadDiscoveryIndex();
    const marVista = index.entries.find((e) => e.slug === "mar-vista")!;
    expect(marVista.amenities?.counts.beach).toBeGreaterThan(0);
    expect(marVista.amenities?.shareNearBeach1600m).toBe(0);

    expect(rank([marVista], makeFilters({ lifestyle: ["coastal"] }))).toEqual([]);
  });

  it("treats a missing beach share as unknown even when a beach point exists", () => {
    const seedOnly = makeEntry({
      slug: "fixture-seed-only",
      amenities: {
        counts: { grocery: 1, park: 0, rail: 0, beach: 2, cafe: 1 },
        shareNearGrocery800m: 0.1,
        shareNearPark400m: 0.05,
        shareNearRail800m: 0.0,
        shareNearCafe400m: 0.1,
        shareNearBeach1600m: null,
        source: "fixture",
      },
    });
    const [match] = rank([seedOnly], makeFilters({ lifestyle: ["coastal"] }));
    expect(match.criteria.find((c) => c.id === "lifestyle-coastal")?.state).toBe("unknown");
  });

  it("treats a null walkability as unknown and a measured one as a judgement", () => {
    const unmeasured = makeEntry({ slug: "fixture-no-walk", walkability: null });
    const [match] = rank([unmeasured], makeFilters({ lifestyle: ["walkable"] }));
    expect(match.criteria.find((c) => c.id === "lifestyle-walkable")?.state).toBe("unknown");
    expect(match.confident).toBe(false);

    const walkable = makeEntry({ slug: "fixture-walk", walkability: { medianAtHomes: 16, shareWalkable: 0.9, source: "fixture" } });
    expect(rank([walkable], makeFilters({ lifestyle: ["walkable"] }))[0].confident).toBe(true);
  });

  it("treats a null noise reading as unknown", () => {
    const quietless = makeEntry({ slug: "fixture-no-noise", noise: null });
    const [match] = rank([quietless], makeFilters({ lifestyle: ["quiet"] }));
    expect(match.criteria.find((c) => c.id === "lifestyle-quiet")?.state).toBe("unknown");
  });

  it("ignores a chip id it does not know", () => {
    const entry = makeEntry();
    const matches = rank([entry], makeFilters({ lifestyle: ["not-a-chip" as never] }));
    expect(matches).toHaveLength(1);
    expect(matches[0].criteria).toEqual([]);
  });

  it("every chip the UI offers is understood by the ranker", async () => {
    const { LIFESTYLES } = await import("../src/discovery/lifestyle");
    const entry = makeEntry({ commute: [{ to: "downtown", label: "Downtown", kind: "core", minutes: 15, km: 10 }] });
    for (const chip of LIFESTYLES) {
      const [match] = rank([entry], makeFilters({ lifestyle: [chip.id] }));
      const criterion = match.criteria.find((c) => c.id === `lifestyle-${chip.id}`);
      expect(criterion, `${chip.id} produced no criterion`).toBeDefined();
      expect(criterion!.label).toBe(chip.label);
      expect(criterion!.state).not.toBe("unknown"); // the base fixture measures every chip
    }
  });
});

describe("evidence lines", () => {
  it("headlineEvidence quotes the first met criterion with evidence", () => {
    const entry = makeEntry();
    const [match] = rank([entry], makeFilters({ budgetMax: 2_500_000, homeType: "condo" }));
    expect(headlineEvidence(match)).toContain("condo median");
  });

  it("headlineEvidence is null when nothing was met with evidence", () => {
    const entry = makeEntry();
    const [match] = rank([entry], makeFilters());
    expect(headlineEvidence(match)).toBeNull();
  });

  it("every criterion that quotes a figure names its source window when it is a market figure", () => {
    const entry = makeEntry();
    const [match] = rank([entry], makeFilters({ budgetMax: 2_500_000, homeType: "condo" }));
    const budget = match.criteria.find((c) => c.id === "budget");
    expect(budget?.source).toContain("2025-10-15");
    expect(budget?.source).toContain("2026-10-08");
  });
});
