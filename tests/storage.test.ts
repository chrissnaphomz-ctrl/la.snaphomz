import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPrefs } from "../src/lib/storage";

const KEY = "snaphomz.la.prefs";

function stored(lifestyle: string[]) {
  const value = JSON.stringify({
    version: 1,
    filters: { query: "", budgetMax: null, homeType: "any", lifestyle },
    lastSlug: null,
    savedAreas: [],
    savedHomes: [],
    sheet: "collapsed",
    renderer: "maplibre",
    comparisonIds: [],
  });
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => (key === KEY ? value : null) } });
}

afterEach(() => vi.unstubAllGlobals());

describe("stored discovery filters", () => {
  it("restores every lifestyle option the UI offers", () => {
    stored(["transit", "services"]);
    expect(loadPrefs().filters.lifestyle).toEqual(["transit", "services"]);
  });

  it("clears the old implicit all-priorities selection during migration", () => {
    stored(["city-access", "jobs", "shopping", "transit", "parks", "walkable", "dining", "coastal", "quiet", "services"]);
    expect(loadPrefs().filters.lifestyle).toEqual([]);
  });
});
