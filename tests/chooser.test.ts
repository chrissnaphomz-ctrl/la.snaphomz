import { describe, expect, it } from "vitest";
import {
  applyRequest,
  choiceSummary,
  describeFilters,
  parseRequest,
  type ParsedRequest,
} from "../src/discovery/chooser";
import { rank } from "../src/discovery/rank";
import { LIFESTYLES } from "../src/discovery/lifestyle";
import { loadDiscoveryIndex, makeFilters } from "./fixtures";
import type { Filters } from "../src/interaction/types";

const index = loadDiscoveryIndex();
const entries = index.entries;
const parse = (text: string) => parseRequest(text, entries);

describe("chooser parser: starter chips", () => {
  it("reads 'Best value near the beach' as coastal and says value is not a filter", () => {
    const parsed = parse("Best value near the beach");
    expect(parsed.matched).toBe(true);
    expect(parsed.lifestyle).toEqual(["coastal"]);
    expect(parsed.budgetMax).toBeNull();
    expect(parsed.homeType).toBeNull();
    expect(parsed.query).toBeNull();
    expect(parsed.unsupported).toHaveLength(1);
    expect(parsed.unsupported[0]).toMatch(/rank.*by value/i);
  });

  it("reads 'Fastest commute under $1.3M' as the nearest price limit plus city access", () => {
    const parsed = parse("Fastest commute under $1.3M");
    expect(parsed.matched).toBe(true);
    expect(parsed.budgetMax).toBe(1_250_000);
    expect(parsed.lifestyle).toEqual(["city-access"]);
    expect(parsed.unsupported).toEqual([]);
    // The option is $1.25M, not the $1.3M asked for, and the difference is stated.
    expect(parsed.caveats.join(" ")).toMatch(/\$1\.3M.*Up to \$1\.25M/);
    // The list is not sorted by drive time, and the popover says so.
    expect(parsed.caveats.join(" ")).toMatch(/not sorted by drive time/i);
  });

  it("reads 'Walkable Westside' as the region search plus the walkable chip", () => {
    const parsed = parse("Walkable Westside");
    expect(parsed.matched).toBe(true);
    expect(parsed.query).toBe("Westside");
    expect(parsed.lifestyle).toEqual(["walkable"]);
    expect(parsed.budgetMax).toBeNull();
    expect(parsed.unsupported).toEqual([]);
    expect(parsed.caveats).toEqual([]);
  });
});

describe("chooser parser: the example request", () => {
  it("reads 'Beach access under $1.6M within 30 mins of DTLA' and keeps the real commute threshold", () => {
    const parsed = parse("Beach access under $1.6M within 30 mins of DTLA");
    expect(parsed.matched).toBe(true);
    expect(parsed.budgetMax).toBe(1_500_000);
    expect(parsed.lifestyle).toEqual(["coastal", "city-access"]);
    expect(parsed.unsupported).toEqual([]);
    expect(parsed.caveats.join(" ")).toMatch(/\$1\.6M.*Up to \$1\.5M/);
    // The threshold named is the one lifestyle.ts states (35 minutes), never the typed 30.
    const hint = LIFESTYLES.find((item) => item.id === "city-access")!.hint;
    expect(hint).toMatch(/35 minutes or less/);
    const commuteNote = parsed.caveats.find((note) => /minutes/.test(note)) ?? "";
    expect(commuteNote).toContain("30 minutes");
    expect(commuteNote).toContain("35 minutes or less");
    expect(commuteNote).not.toMatch(/within 30 minutes/);
  });
});

describe("chooser parser: filters and honesty", () => {
  it("maps a home type and a price limit to the nearest option at or below", () => {
    const parsed = parse("condo under $1.2M near a quiet park");
    expect(parsed.homeType).toBe("condo");
    expect(parsed.budgetMax).toBe(1_000_000);
    expect(parsed.lifestyle).toEqual(["parks", "quiet"]);
    expect(parsed.caveats.join(" ")).toMatch(/Up to \$1M/);
  });

  it("keeps a neighborhood name as the query and reads townhouse as condo", () => {
    const parsed = parse("Townhouse in Santa Monica");
    expect(parsed.query).toBe("Santa Monica");
    expect(parsed.homeType).toBe("condo");
    expect(parsed.lifestyle).toEqual([]);
  });

  it("reads a ZIP code as the query", () => {
    const parsed = parse("90291");
    expect(parsed.query).toBe("90291");
    expect(parsed.matched).toBe(true);
  });

  it("reads a neighborhood that contains a filter word as the place only", () => {
    const parsed = parse("Hermosa Beach");
    expect(parsed.query).toBe("Hermosa Beach");
    expect(parsed.lifestyle).toEqual([]);
  });

  it("sets no price limit below the lowest option and says why", () => {
    const parsed = parse("under $500K");
    expect(parsed.matched).toBe(false);
    expect(parsed.budgetMax).toBeNull();
    expect(parsed.caveats.join(" ")).toMatch(/lowest price limit offered is Up to \$800K/);
    const current = makeFilters({ budgetMax: 2_000_000 });
    expect(applyRequest(current, parsed)).toBe(current);
  });

  it("says what the data does not answer instead of guessing", () => {
    const parsed = parse("good schools and safe");
    expect(parsed.matched).toBe(false);
    expect(parsed.unsupported.join(" ")).toMatch(/School quality is not in this data/);
    expect(parsed.unsupported.join(" ")).toMatch(/Safety and crime are not in this data/);
    const current = makeFilters({ query: "Venice" });
    expect(applyRequest(current, parsed)).toEqual(current);
  });

  it("reports a travel time that is not city access and leaves it out", () => {
    const parsed = parse("within 20 mins of Santa Monica");
    expect(parsed.query).toBe("Santa Monica");
    expect(parsed.lifestyle).toEqual([]);
    expect(parsed.unsupported.join(" ")).toMatch(/No filter takes a travel time of 20 minutes/);
    expect(parsed.unsupported.join(" ")).toMatch(/35 minutes or less/);
  });

  it("names nothing and changes nothing for gibberish", () => {
    const parsed = parse("asdf qwerty");
    expect(parsed.matched).toBe(false);
    expect(parsed.query).toBeNull();
    expect(parsed.budgetMax).toBeNull();
    expect(parsed.homeType).toBeNull();
    expect(parsed.lifestyle).toEqual([]);
    expect(parsed.unsupported.join(" ")).toMatch(/Not understood: “asdf qwerty”/);
    const current = makeFilters({ budgetMax: 1_500_000, homeType: "house", lifestyle: ["coastal"], query: "Venice" });
    expect(applyRequest(current, parsed)).toEqual(current);
  });

  it("does not guess between a house and a condo", () => {
    const parsed = parse("house or condo under $2M");
    expect(parsed.homeType).toBeNull();
    expect(parsed.budgetMax).toBe(2_000_000);
    expect(parsed.unsupported.join(" ")).toMatch(/both a house and a condo/);
  });

  it("reads multiple words of a name and the beach together", () => {
    const parsed = parse("Walkable Westside near the beach");
    expect(parsed.query).toBe("Westside");
    expect(parsed.lifestyle).toEqual(["walkable", "coastal"]);
    expect(parsed.unsupported).toEqual([]);
  });
});

describe("chooser apply", () => {
  it("replaces price, type and priorities but keeps an existing area search when none is named", () => {
    const current: Filters = makeFilters({ query: "Venice", budgetMax: 2_000_000, homeType: "house", lifestyle: ["parks", "dining"] });
    const next = applyRequest(current, parse("condo near the beach"));
    expect(next).toEqual({ query: "Venice", budgetMax: null, homeType: "condo", lifestyle: ["coastal"] });
  });

  it("replaces the area search when the request names a place", () => {
    const current: Filters = makeFilters({ query: "Venice" });
    const next = applyRequest(current, parse("Walkable Westside"));
    expect(next).toEqual({ query: "Westside", budgetMax: null, homeType: "any", lifestyle: ["walkable"] });
  });
});

describe("describeFilters", () => {
  it("states each filter with the same thresholds the chips and select state", () => {
    const filters: Filters = { query: "Westside", budgetMax: 1_250_000, homeType: "condo", lifestyle: ["walkable", "city-access"] };
    const lines = describeFilters(filters);
    expect(lines[0]).toBe("condo median sale price up to $1.25M");
    expect(lines[1]).toMatch(/^walkable \(walkability at homes of 12 out of 20 or more\)$/);
    expect(lines[2]).toBe("city access (a commute to Downtown LA of 35 minutes or less)");
    expect(lines[3]).toBe("in Westside");
  });

  it("uses US spelling for the quietness chip", () => {
    const lines = describeFilters({ query: "", budgetMax: null, homeType: "any", lifestyle: ["quiet"] });
    expect(lines[0]).toContain("neighborhood quietness");
    expect(lines[0]).not.toContain("neighbourhood");
  });
});

describe("choiceSummary", () => {
  const summaryFor = (parsed: ParsedRequest, current: Filters = makeFilters()) => {
    const next = applyRequest(current, parsed);
    return { next, summary: choiceSummary(next, rank(entries, next)) };
  };

  it("names the top matches and why they were selected, in one sentence", () => {
    const { next, summary } = summaryFor(parse("Best value near the beach"));
    const confident = rank(entries, next).filter((match) => match.confident);
    expect(confident.length).toBeGreaterThan(2);
    expect(summary).toContain(confident[0].entry.name);
    expect(summary).toContain("coastal access");
    expect(summary).toContain("a quarter of homes within a mile of the beach");
    expect(summary).toMatch(/match every filter/);
    expect(summary.endsWith(".")).toBe(true);
    expect(summary.slice(0, -1).includes(". ")).toBe(false);
  });

  it("describes a region-only request by the order the list actually uses", () => {
    const { next, summary } = summaryFor(parse("Westside"));
    expect(summary).toMatch(/^13 areas match “Westside”; /);
    expect(summary).toContain("closed-sales volume");
    expect(next.query).toBe("Westside");
  });

  it("is honest when nothing matches", () => {
    const filters: Filters = { query: "zzzz", budgetMax: 1_000_000, homeType: "any", lifestyle: [] };
    const summary = choiceSummary(filters, rank(entries, filters));
    expect(summary).toMatch(/^No area in the data meets every filter just applied/);
  });

  it("says when no area can be confirmed with the data we have", () => {
    // Contrived: a filter combination with no confident match still explains the partial group.
    const filters: Filters = { query: "", budgetMax: 800_000, homeType: "condo", lifestyle: ["coastal"] };
    const matches = rank(entries, filters);
    if (matches.some((match) => match.confident)) return; // the shipped data changed; nothing to assert here
    const summary = choiceSummary(filters, matches);
    expect(summary).toMatch(/No area can be confirmed against every filter/);
    expect(summary).toMatch(/come closest, missing/);
  });
});
