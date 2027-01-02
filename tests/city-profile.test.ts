import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildCityProfile, marketWindowLabel } from "../src/story/cityProfile";
import type { DiscoveryEntry, DiscoveryIndex } from "../src/discovery/types";
import type { Neighborhood } from "../src/types";

const index = JSON.parse(readFileSync("cities/la/data/discovery-index.json", "utf8")) as DiscoveryIndex;
const town = (slug: string) => JSON.parse(readFileSync(`cities/la/data/${slug}.json`, "utf8")) as Neighborhood;
const entry = (slug: string) => index.entries.find((e) => e.slug === slug) ?? null;

/** A town stripped to almost nothing, to prove missing fields are omitted rather than zeroed. */
function bare(overrides: Partial<Neighborhood> = {}): Neighborhood {
  const data = town("santa-monica");
  return {
    ...data,
    market: { ...data.market, all: { ...data.market.all, count: 0, medianPrice: 0 }, window: { from: "", to: "" } },
    schools: [],
    pois: null,
    walkability: null,
    routes: null,
    sources: {},
    ...overrides,
  };
}

describe("city profile facts (hero header)", () => {
  it("shows sub-region, median sale price and closed sales as labelled figures for Santa Monica", () => {
    const profile = buildCityProfile(town("santa-monica"), entry("santa-monica"));
    expect(profile.name).toBe("Santa Monica");
    const byId = Object.fromEntries(profile.facts.map((f) => [f.id, f]));
    expect(byId.region).toMatchObject({ label: "Sub-region", value: "Westside" });
    expect(byId.median).toMatchObject({ label: "Median sale price", value: "$1.8M" });
    expect(byId.sales).toMatchObject({ label: "Closed sales · last 12 months", value: "583", note: "Oct 2025 – Oct 2026" });
  });

  it("omits the median price when it was never measured instead of printing $0", () => {
    const profile = buildCityProfile(bare(), null);
    expect(profile.facts.map((f) => f.id)).not.toContain("median");
    // A recorded zero sales count is a real count, not an unknown, so it stays.
    expect(profile.facts.find((f) => f.id === "sales")?.value).toBe("0");
    // With no window dates the sales figure has no date note rather than a made-up one.
    expect(profile.facts.find((f) => f.id === "sales")?.note).toBeUndefined();
  });

  it("formats the market window only from real ISO months", () => {
    expect(marketWindowLabel({ from: "2025-10-14", to: "2026-10-09" })).toBe("Oct 2025 – Oct 2026");
    expect(marketWindowLabel({ from: "", to: "2026-10-09" })).toBeNull();
    expect(marketWindowLabel({ from: "2025-13-01", to: "2026-10-09" })).toBeNull();
    expect(marketWindowLabel(null)).toBeNull();
  });
});

describe("city profile evidence scorecard", () => {
  it("lists the five measured facts for a coastal town, from its own file", () => {
    const profile = buildCityProfile(town("santa-monica"), entry("santa-monica"));
    const byId = Object.fromEntries(profile.evidence.map((e) => [e.id, e]));
    expect(profile.evidence.map((e) => e.id)).toEqual(["walkability", "park", "grocery", "beach", "schools"]);
    expect(byId.walkability).toMatchObject({ value: "15.8 / 20", note: "93% in walkable blocks" });
    expect(byId.park).toMatchObject({ label: "Near a park", value: "42%", note: "homes within a 5-min walk" });
    expect(byId.grocery).toMatchObject({ label: "Near a grocery", value: "72%", note: "homes within a 10-min walk" });
    expect(byId.beach).toMatchObject({ label: "Near the beach", value: "42%", note: "homes within a mile" });
    // Schools are a directory count; there is no rating anywhere in the dataset and the note says so.
    expect(byId.schools).toMatchObject({ label: "Public schools", value: "18", note: "no ratings in the data" });
    expect(profile.evidenceSource).toContain("EPA National Walkability Index");
    expect(profile.evidenceSource).toContain("OpenStreetMap contributors");
    expect(profile.evidenceSource).toContain("California Department of Education");
  });

  it("omits beach data for an inland town instead of showing 0%", () => {
    const profile = buildCityProfile(town("sherman-oaks"), entry("sherman-oaks"));
    expect(profile.evidence.map((e) => e.id)).toEqual(["walkability", "park", "grocery", "schools"]);
    // The beach scorecard cell is absent entirely, not a 0% or a dash.
    expect(profile.evidence.some((e) => /beach/i.test(`${e.id} ${e.label}`))).toBe(false);
    const byId = Object.fromEntries(profile.evidence.map((e) => [e.id, e]));
    expect(byId.park).toMatchObject({ value: "12%" });
    expect(byId.grocery).toMatchObject({ value: "53%" });
    expect(byId.schools).toMatchObject({ value: "12" });
  });

  it("shows no evidence at all when no evidence figure exists, and never a fake rating", () => {
    const profile = buildCityProfile(bare(), null);
    expect(profile.evidence).toEqual([]);
    expect(profile.evidenceSource).toBeNull();
    expect(JSON.stringify(profile)).not.toMatch(/rating\s*[:\d]/i);
  });

  it("falls back to the discovery entry when the town file lacks a places or walkability block", () => {
    const profile = buildCityProfile(bare(), entry("sherman-oaks"));
    const ids = profile.evidence.map((e) => e.id);
    expect(ids).toEqual(["walkability", "park", "grocery", "schools"]);
    const byId = Object.fromEntries(profile.evidence.map((e) => [e.id, e]));
    expect(byId.walkability?.value).toBe("15.7 / 20");
    expect(byId.park?.value).toBe("12%");
    expect(byId.schools?.value).toBe("12");
  });
});

describe("city profile drive times", () => {
  it("uses the discovery index's own commute legs and names them as its estimate", () => {
    const profile = buildCityProfile(town("santa-monica"), entry("santa-monica"));
    expect(profile.commute.map((c) => [c.name, c.minutes])).toEqual([
      ["Downtown LA", 21],
      ["LAX", 17],
      ["Santa Monica Pier", 4],
    ]);
    expect(profile.commuteSource).toContain("Discovery index estimate");
    expect(profile.commuteSource).toContain("OSRM");
    // The audit asked for Century City, Culver City and Burbank; the data carries none of them, so
    // none of them may appear.
    const text = JSON.stringify(profile);
    expect(text).not.toMatch(/Century City|Culver City|Burbank/);
  });

  it("omits drive times entirely when the discovery index has not arrived", () => {
    const profile = buildCityProfile(town("santa-monica"), null);
    expect(profile.commute).toEqual([]);
    expect(profile.commuteSource).toBeNull();
    // The rest of the profile still comes from the town file.
    expect(profile.evidence.length).toBe(5);
  });

  it("skips legs without minutes or a destination and falls back to the short label", () => {
    const base = entry("santa-monica")!;
    const partial: DiscoveryEntry = {
      ...base,
      commute: [
        { to: null, label: "Downtown", kind: "core", minutes: 21, km: 23.8 },
        { to: "LAX", label: "LAX", kind: "airport", minutes: null, km: 14.5 },
        { to: null, label: null, kind: "beach", minutes: 9, km: 2 },
      ],
    };
    const profile = buildCityProfile(town("santa-monica"), partial);
    expect(profile.commute.map((c) => [c.name, c.minutes])).toEqual([["Downtown", 21]]);
  });
});
