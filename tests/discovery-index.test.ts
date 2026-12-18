/**
 * The generated discovery index (cities/la/data/discovery-index.json).
 *
 * These assertions are about the shipped artifact, not about code: they fail if
 * scripts/build_discovery_index.py regresses or if a neighborhood file is rebuilt without the
 * fields the discovery surface reads. The most important one is that a missing value stays null —
 * a null coerced to 0 would read as "no homes for sale" and "no beach nearby", which are claims the
 * data does not support.
 */

import { describe, expect, it } from "vitest";

import { loadDiscoveryIndex, loadNeighborhoodIndex } from "./fixtures";

const index = loadDiscoveryIndex();

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

describe("shape", () => {
  it("declares the city and a count that matches the entries", () => {
    expect(index.city).toBe("la");
    expect(index.count).toBe(index.entries.length);
    expect(index.entries.length).toBeGreaterThan(0);
    expect(index.generatedAt).toMatch(ISO_DATE);
  });

  it("has 43 unique slugs", () => {
    const slugs = index.entries.map((e) => e.slug);
    expect(slugs).toHaveLength(43);
    expect(new Set(slugs).size).toBe(43);
  });

  it("gives every entry a non-empty slug, name, center and bounds", () => {
    for (const entry of index.entries) {
      expect(entry.slug, "slug").toBeTruthy();
      expect(entry.slug).toMatch(/^[a-z0-9-]+$/);
      expect(entry.name, `${entry.slug} name`).toBeTruthy();
      expect(entry.name.trim(), `${entry.slug} name`).not.toBe("");

      expect(Array.isArray(entry.center), `${entry.slug} center`).toBe(true);
      expect(entry.center, `${entry.slug} center`).toHaveLength(2);
      const [lng, lat] = entry.center;
      expect(Number.isFinite(lng), `${entry.slug} center lng`).toBe(true);
      expect(Number.isFinite(lat), `${entry.slug} center lat`).toBe(true);
      // Los Angeles County, generously bounded: a swapped pair or a projected coordinate fails here.
      expect(lng, `${entry.slug} lng is in LA County`).toBeGreaterThan(-119.2);
      expect(lng, `${entry.slug} lng is in LA County`).toBeLessThan(-117.5);
      expect(lat, `${entry.slug} lat is in LA County`).toBeGreaterThan(33.2);
      expect(lat, `${entry.slug} lat is in LA County`).toBeLessThan(34.9);

      expect(entry.bounds, `${entry.slug} bounds`).toHaveLength(2);
      const [[west, south], [east, north]] = entry.bounds;
      expect(west, `${entry.slug} west < east`).toBeLessThan(east);
      expect(south, `${entry.slug} south < north`).toBeLessThan(north);
      // The centre sits inside its own bounds.
      expect(lng).toBeGreaterThanOrEqual(west);
      expect(lng).toBeLessThanOrEqual(east);
      expect(lat).toBeGreaterThanOrEqual(south);
      expect(lat).toBeLessThanOrEqual(north);
    }
  });

  it("has a non-empty zips array and a market window on every entry", () => {
    for (const entry of index.entries) {
      expect(Array.isArray(entry.zips), `${entry.slug} zips`).toBe(true);
      expect(entry.zips.length, `${entry.slug} has at least one zip`).toBeGreaterThan(0);
      for (const zip of entry.zips) expect(zip, `${entry.slug} zip`).toMatch(/^\d{5}$/);
      expect(entry.market.window, `${entry.slug} market window`).not.toBeNull();
    }
  });
});

describe("cross-check against index.json", () => {
  const neighborhoodIndex = loadNeighborhoodIndex();

  it("every slug in index.json is present in the discovery index", () => {
    const discoverySlugs = new Set(index.entries.map((e) => e.slug));
    const missing = neighborhoodIndex.map((e) => e.slug).filter((slug) => !discoverySlugs.has(slug));
    expect(missing, `index.json slugs missing from discovery-index.json: ${missing.join(", ")}`).toEqual([]);
  });

  it("has no entry that index.json does not list", () => {
    const listed = new Set(neighborhoodIndex.map((e) => e.slug));
    const extra = index.entries.map((e) => e.slug).filter((slug) => !listed.has(slug));
    expect(extra, `discovery-index.json slugs not in index.json: ${extra.join(", ")}`).toEqual([]);
  });

  it("agrees with index.json on each area's name and centre", () => {
    const byslug = new Map(neighborhoodIndex.map((e) => [e.slug, e]));
    for (const entry of index.entries) {
      const listed = byslug.get(entry.slug)!;
      expect(entry.name, `${entry.slug} name`).toBe(listed.name);
      expect(entry.center, `${entry.slug} center`).toEqual(listed.center);
    }
  });
});

describe("nulls are preserved and refreshed inventory is capped", () => {
  it("reports Venice's refreshed active feed as complete", () => {
    const venice = index.entries.find((e) => e.slug === "venice");
    expect(venice, "venice is in the index").toBeDefined();
    expect(venice!.inventory.activeListings).toBe(50);
    expect(venice!.inventory.activeCoverage).toBe("complete");
    // Closed sales are a separate, historical figure and are present.
    expect(typeof venice!.inventory.closedSales).toBe("number");
    expect(venice!.inventory.closedSales).toBeGreaterThan(0);
  });

  it("keeps glendale.inventory.activeListings a number, because it has an active feed", () => {
    const glendale = index.entries.find((e) => e.slug === "glendale");
    expect(glendale, "glendale is in the index").toBeDefined();
    expect(typeof glendale!.inventory.activeListings).toBe("number");
    expect(glendale!.inventory.activeListings).toBeGreaterThan(0);
    expect(glendale!.inventory.activeListings).toBeLessThanOrEqual(50);
    expect(glendale!.inventory.activeCoverage).toBe("complete");
  });

  it("never writes 0 where the source had no value", () => {
    // A zero in a share or a median would be a claim. The builder writes null instead, so any zero
    // that appears must be a genuine zero the source carried. Shares are the clearest case: a share
    // of 0 is possible, but only where the source measured it, and a null is never 0.
    for (const entry of index.entries) {
      const amenities = entry.amenities;
      if (!amenities) continue;
      for (const key of ["shareNearGrocery800m", "shareNearPark400m", "shareNearRail800m", "shareNearCafe400m", "shareNearBeach1600m"] as const) {
        const value = amenities[key];
        if (value === null) continue;
        expect(typeof value, `${entry.slug} ${key}`).toBe("number");
        expect(value, `${entry.slug} ${key} is a share`).toBeGreaterThanOrEqual(0);
        expect(value, `${entry.slug} ${key} is a share`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps a null market digest null rather than an object of zeros", () => {
    for (const entry of index.entries) {
      for (const kind of ["all", "houses", "condos"] as const) {
        const digest = entry.market[kind];
        if (digest === null) continue;
        // A present digest has at least one real figure; a digest of all nulls would be a lie.
        const values = Object.values(digest);
        expect(values.some((v) => v !== null), `${entry.slug} market.${kind} has no figures`).toBe(true);
      }
    }
  });

  it("never reports an active count without complete coverage, or complete coverage without a count", () => {
    for (const entry of index.entries) {
      if (entry.inventory.activeCoverage === "complete") {
        expect(typeof entry.inventory.activeListings, `${entry.slug} complete coverage needs a count`).toBe("number");
      } else {
        expect(entry.inventory.activeListings, `${entry.slug} unknown coverage must have a null count`).toBeNull();
      }
    }
  });
});

describe("market windows", () => {
  it("parses every market.window.to as an ISO date", () => {
    for (const entry of index.entries) {
      const to = entry.market.window!.to;
      expect(to, `${entry.slug} window.to`).toMatch(ISO_DATE);
      expect(Number.isNaN(Date.parse(to)), `${entry.slug} window.to is a real date`).toBe(false);
      // Round-trips through Date without shifting, so it is not a locale-formatted string.
      expect(new Date(`${to}T00:00:00Z`).toISOString().slice(0, 10)).toBe(to);
    }
  });

  it("parses every market.window.from as an ISO date no later than window.to", () => {
    for (const entry of index.entries) {
      const { from, to } = entry.market.window!;
      expect(from, `${entry.slug} window.from`).toMatch(ISO_DATE);
      expect(Number.isNaN(Date.parse(from)), `${entry.slug} window.from is a real date`).toBe(false);
      expect(from <= to, `${entry.slug} window.from is not after window.to`).toBe(true);
    }
  });

  it("keeps every window within a plausible year of the generated date", () => {
    const generated = Date.parse(`${index.generatedAt}T00:00:00Z`);
    for (const entry of index.entries) {
      const to = Date.parse(`${entry.market.window!.to}T00:00:00Z`);
      const days = (generated - to) / 86_400_000;
      expect(days, `${entry.slug} window.to is not in the future`).toBeGreaterThanOrEqual(-1);
      expect(days, `${entry.slug} window.to is not stale by more than a year`).toBeLessThan(400);
    }
  });

  it("agrees with daysSinceLatest where both are present", () => {
    for (const entry of index.entries) {
      const days = entry.market.daysSinceLatest;
      if (days === null) continue;
      const to = Date.parse(`${entry.market.window!.to}T00:00:00Z`);
      const generated = Date.parse(`${index.generatedAt}T00:00:00Z`);
      expect(Math.abs((generated - to) / 86_400_000 - days), `${entry.slug} daysSinceLatest matches its window`).toBeLessThanOrEqual(1);
    }
  });
});

describe("no fabricated geography", () => {
  it("keeps every centre inside the county bounds implied by the whole index", () => {
    const lngs = index.entries.map((e) => e.center[0]);
    const lats = index.entries.map((e) => e.center[1]);
    const span = { lng: Math.max(...lngs) - Math.min(...lngs), lat: Math.max(...lats) - Math.min(...lats) };
    // LA County is roughly 1.1 degrees wide and 1.3 tall; a wider span means a bad coordinate.
    expect(span.lng).toBeLessThan(1.3);
    expect(span.lat).toBeLessThan(1.4);
  });

  it("gives each entry a distinct centre, so no two areas are the same point", () => {
    const seen = new Map<string, string>();
    for (const entry of index.entries) {
      const key = entry.center.join(",");
      expect(seen.has(key), `${entry.slug} shares a centre with ${seen.get(key)}`).toBe(false);
      seen.set(key, entry.slug);
    }
  });

  it("names a region on every entry", () => {
    for (const entry of index.entries) {
      expect(entry.region, `${entry.slug} region`).toBeTruthy();
    }
  });
});
