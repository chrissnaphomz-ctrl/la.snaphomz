import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { Discovery } from "../src/discovery/Discovery";
import { Comparison, comparisonRows, filterGroups, sharedCommute } from "../src/discovery/Comparison";
import { CompareTray } from "../src/discovery/CompareTray";
import { ResultsPanel, gapPillText, positiveMetrics } from "../src/discovery/ResultsPanel";
import { rank } from "../src/discovery/rank";
import { loadDiscoveryIndex, makeEntry, makeFilters } from "./fixtures";
import type { DiscoveryEntry } from "../src/discovery/types";
import type { Filters } from "../src/interaction/types";

const index = loadDiscoveryIndex();
const noop = () => {};

/** The rendered text without React's comment separators or tag markup, for wording assertions. */
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function render(filters: Filters, extra: Record<string, unknown> = {}) {
  return renderToString(
    h(Discovery, {
      index,
      error: null,
      filters,
      onFilters: noop,
      focused: null,
      onFocus: noop,
      selected: null,
      onSelect: noop,
      onOpen: noop,
      compareIds: [],
      onCompareToggle: noop,
      onCompareOpen: noop,
      onResetFilters: noop,
      ...extra,
    }),
  );
}

describe("discovery render", () => {
  it("renders every area with no filters", () => {
    const html = render(makeFilters());
    expect(html).toContain("Venice");
    expect(html).toContain("43 areas");
  });

  it("filters by query", () => {
    const html = render(makeFilters({ query: "venice" }));
    expect(html).toContain("Venice");
    expect(html).not.toContain("Torrance");
  });

  it("shows no matches honestly", () => {
    const html = render(makeFilters({ query: "zzzz" }));
    expect(html).toContain("No matches");
    expect(html).toContain("Clear filters");
  });

  it("renders a 1.5M coastal condo search with unknown criteria", () => {
    const html = render(makeFilters({ budgetMax: 1_500_000, homeType: "condo", lifestyle: ["coastal"] }));
    expect(html).toContain("Under $1.5M");
    expect(html).toContain("is-unknown");
    // The unknown criteria still appear in the evidence list, but never as an "Unverified" warning.
    expect(text(html)).not.toMatch(/unverified|missing data|incomplete/i);
  });

  it("keeps the original beach and grocery house search out of the 'match all filters' group", () => {
    const html = render(makeFilters({budgetMax:1250000,homeType:"house",lifestyle:["coastal","grocery"]}));
    // Measured misses are filtered out; areas whose data cannot answer a selected filter remain in
    // the separate "Other areas" group and say what was not measured. No old warning wording.
    expect(text(html)).toMatch(/\d+ match all filters · \d+ other areas/);
    expect(text(html)).toContain("Other areas · ");
    expect(text(html)).not.toMatch(/incomplete|unverified|missing data/i);
    expect(html).toContain("Van Nuys");
    expect(html).toContain("Try one change");
    expect(html).not.toContain('class="fit-good"');
  });

  it("places measured coastal matches before incomplete areas", () => {
    const html = render(makeFilters({lifestyle:["coastal"]}));
    expect(html).toContain('class="fit-good"');
    expect(html.indexOf('class="fit-gap"')).toBeGreaterThan(html.lastIndexOf('class="fit-good"'));
    expect(html).toContain("Lowest median price");
  });

  it("renders the loading shimmer", () => {
    const html = renderToString(
      h(Discovery, {
        index: null,
        error: null,
        filters: makeFilters(),
        onFilters: noop,
        focused: null,
        onFocus: noop,
        selected: null,
        onSelect: noop,
        onOpen: noop,
        compareIds: [],
        onCompareToggle: noop,
        onCompareOpen: noop,
        onResetFilters: noop,
      }),
    );
    expect(html).toContain("disc-shimmer");
  });

  it("renders the error state", () => {
    const html = renderToString(
      h(Discovery, {
        index: null,
        error: "Could not load the neighborhood list (HTTP 404).",
        filters: makeFilters(),
        onFilters: noop,
        focused: null,
        onFocus: noop,
        selected: null,
        onSelect: noop,
        onOpen: noop,
        compareIds: [],
        onCompareToggle: noop,
        onCompareOpen: noop,
        onResetFilters: noop,
      }),
    );
    expect(html).toContain("Neighborhoods unavailable");
    expect(html).toContain("HTTP 404");
  });

  it("renders one unified search box instead of two stacked inputs", () => {
    const html = render(makeFilters());
    expect(html).toContain('placeholder="Search neighborhood, ZIP, or street address..."');
    expect(html).toContain("Search neighborhood, ZIP, or street address");
    expect(html.match(/role="combobox"/g)).toHaveLength(1);
    expect(html).not.toContain("Enter a street address");
    expect(html).not.toContain("Neighborhood, ZIP or region");
    expect(html).not.toContain("disc-address");
  });

  it("shows the first four lifestyle chips and folds the rest behind + More filters", () => {
    const html = render(makeFilters());
    for (const label of ["Walkable", "Parks nearby", "Groceries nearby", "Coastal access"]) {
      expect(html).toContain(label);
    }
    expect(html).toMatch(/aria-expanded="false" aria-controls="disc-more-filters">\+ More filters<\/button>/);
    // The rest of the pills are not in the row until the popover is opened...
    expect(html).not.toContain("Neighborhood quietness");
    expect(html).not.toContain("Dining &amp; cafés");
    // ...and the popover itself is not in the page while it is closed.
    expect(html).not.toContain('id="disc-more-filters"');
  });

  it("keeps an active filter from the popover visible in the row", () => {
    const html = render(makeFilters({ lifestyle: ["quiet"] }));
    expect(html).toMatch(/class="disc-chip is-on" aria-pressed="true"[^>]*><span[^>]*>✓<\/span>Neighborhood quietness<\/button>/);
    expect(html).not.toContain("Neighbourhood quietness");
    expect(html).not.toContain("Dining &amp; cafés");
  });

  it("renders the collapsible sidebar toggle bound to the panel", () => {
    const html = render(makeFilters());
    expect(html).toContain('class="disc-dock"');
    expect(html).toMatch(/class="disc-panel-toggle" aria-expanded="true" aria-controls="disc-panel-body"/);
    expect(html).toContain('id="disc-panel-body"');
    expect(html).not.toContain("is-panel-hidden");
  });

  it("renders the Help me choose trigger as a closed dialog button", () => {
    const html = render(makeFilters());
    expect(html).toMatch(/id="disc-chooser-trigger"/);
    expect(html).toMatch(/aria-expanded="false" aria-controls="disc-chooser-pop" aria-haspopup="dialog"/);
    // The popover itself is client-side only and is not in the page until opened.
    expect(html).not.toContain('id="disc-chooser-pop"');
  });

  it("announces the split as match all filters / other areas and prints the full-year sales period", () => {
    const html = render(makeFilters({ budgetMax: 1250000, homeType: "house", lifestyle: ["coastal", "grocery"] }));
    expect(html).toMatch(/\d+ match all filters, \d+ other areas/);
    // Server rendering splits adjacent text nodes with comments; read the text without them.
    const text = html.replace(/<!-- -->/g, "");
    expect(text).toContain("Closed sales · Oct 2025 – Oct 2026");
    expect(text).not.toContain("Oct 25");
    expect(text).not.toContain("Oct 26");
  });

  it("renders the tray and the full comparison with refreshed inventory", () => {
    const tray = renderToString(
      h(CompareTray, { index, ids: ["venice", "marina-del-rey"], onRemove: noop, onAdd: noop, onClose: noop, onInspect: noop }),
    );
    expect(tray).toContain("Venice");
    expect(tray).toContain("For sale now");
    expect(tray).toContain("50");
    const full = renderToString(
      h(Comparison, { index, ids: ["venice", "marina-del-rey", "glendale"], onRemove: noop, onAdd: noop, onClose: noop, onInspect: noop }),
    );
    expect(full).toContain("Median sale price");
    expect(full).toContain("For sale now");
    expect(full).toContain("50");
    expect(full).toContain("day");
  });
});

/* ------------------------------------------------------------------ audit wording, pills, compare rows */

const amenitiesFixture = (shareNearBeach1600m: number | null, shareNearRail800m: number | null) => ({
  counts: { grocery: 3, park: 2, rail: 1, beach: 1, cafe: 9, hospital: 2, pharmacy: 5 },
  shareNearGrocery800m: 0.7,
  shareNearPark400m: 0.6,
  shareNearRail800m,
  shareNearCafe400m: 0.5,
  shareNearBeach1600m,
  source: "fixture",
});

const renderPanel = (matches: ReturnType<typeof rank>, filters: Filters) =>
  renderToString(
    h(ResultsPanel, {
      entries: matches,
      filters,
      focused: null,
      selected: null,
      onFocus: noop,
      onSelect: noop,
      compareIds: [],
      onCompareToggle: noop,
      onOpen: noop,
      collapsed: false,
      onToggle: noop,
    }),
  );

describe("audit: neutral gaps and visible positives on the cards", () => {
  it("says 'match all filters' / 'other areas' and never the old warning words", () => {
    const html = render(makeFilters({ lifestyle: ["coastal"] }));
    const label = text(html);
    expect(label).toMatch(/\d+ match all filters · \d+ other areas/);
    expect(label).toContain("Other areas · ");
    expect(label).not.toMatch(/incomplete|unverified|missing data/i);
    // The group's screen-reader label is neutral too, not only its visible summary.
    expect(html).not.toContain('aria-label="Missing data"');
  });

  it("shows a neutral 'Not coastal' pill for inland areas when Coastal access is the only gap", () => {
    const filters = makeFilters({ lifestyle: ["coastal"] });
    const html = render(filters);
    expect(html).toContain('<span class="fit-gap">Not coastal</span>');
    // Sherman Oaks and Glendale are inland: they sit in the Other areas group with the pill.
    const label = text(html);
    expect(label.indexOf("Other areas · ")).toBeGreaterThan(-1);
    for (const name of ["Sherman Oaks", "Glendale"]) {
      expect(label.indexOf(name)).toBeGreaterThan(label.indexOf("Other areas · "));
    }
    expect(html).not.toContain("Unverified");
  });

  it("names what was not measured when the gap is not beach access", () => {
    const filters = makeFilters({ lifestyle: ["transit"] });
    const entry = makeEntry({
      slug: "fixture-inland-transit",
      name: "Fixture Inland Transit",
      amenities: amenitiesFixture(0.4, null),
      commute: [{ to: "Downtown LA", label: "Downtown", kind: "core", minutes: 25, km: null }],
    });
    const matches = rank([entry], filters);
    expect(matches[0].confident).toBe(false);
    const html = renderPanel(matches, filters);
    expect(html).toContain('<span class="fit-gap">Not measured for this area: Public transportation</span>');
    expect(text(html)).toContain("Not measured for this area: Public transportation");
    expect(text(html)).not.toMatch(/unverified|missing data|incomplete/i);
    // Gap wording and the pill helper agree.
    expect(gapPillText(matches[0].criteria.filter((c) => c.state === "unknown"))).toBe("Not measured for this area: Public transportation");
  });

  it("keeps an area's positive metrics visible in the Other areas group", () => {
    const filters = makeFilters({ lifestyle: ["coastal"] });
    const matches = rank(index.entries, filters);
    const partial = matches.filter((m) => !m.confident);
    const html = render(filters);
    const label = text(html);
    // Real figures: Sherman Oaks is 23 minutes from Downtown LA and had 575 closed sales in the window.
    expect(label).toContain("23 min to Downtown LA · 575 closed sales");
    expect(label).toContain("21 min to Downtown LA · 631 closed sales");
    // One plain line per area in the Other areas group, and none on the areas that match all filters.
    expect((html.match(/class="fit-positive"/g) ?? []).length).toBe(partial.length);
    expect(partial.length).toBeGreaterThan(0);
  });

  it("omits missing pieces of the positives line instead of printing zero or a dash", () => {
    const noCommute = makeEntry({
      slug: "fixture-no-commute",
      commute: [],
      inventory: { closedSales: 40, activeListings: null, activeCoverage: "unknown" },
    });
    expect(positiveMetrics(noCommute, 40)).toBe("40 closed sales");
    expect(positiveMetrics(noCommute, null)).toBe("40 closed sales");
    const noMinutes = makeEntry({
      slug: "fixture-no-minutes",
      commute: [{ to: "Downtown LA", label: "Downtown", kind: "core", minutes: null, km: null }],
      inventory: { closedSales: 12, activeListings: null, activeCoverage: "unknown" },
    });
    expect(positiveMetrics(noMinutes, 12)).toBe("12 closed sales");
    const bare = makeEntry({ slug: "fixture-bare", commute: [], inventory: { closedSales: undefined as unknown as number, activeListings: null, activeCoverage: "unknown" } });
    expect(positiveMetrics(bare, null)).toBeNull();
    expect(positiveMetrics(noCommute, 0)).toBe("0 closed sales");
  });
});

describe("audit: comparison table rows", () => {
  const renderComparison = (ids: string[], filters?: Filters) =>
    renderToString(
      h(Comparison, {
        index,
        ids,
        onRemove: noop,
        onAdd: noop,
        onClose: noop,
        onInspect: noop,
        ...(filters ? { filters } : {}),
      }),
    );

  it("has the five metrics the audit asks for: median, closed sales, beach proximity, DTLA drive, filters", () => {
    const html = renderComparison(["santa-monica", "redondo-beach", "marina-del-rey"], makeFilters({ lifestyle: ["coastal"] }));
    const label = text(html);
    expect(label).toContain("Median sale price");
    expect(label).toContain("Sales in the window");
    expect(label).toContain("Homes within a mile of the beach");
    expect(label).toContain("Drive to Downtown LA");
    expect(label).toContain("Your filters");
    // The core leg's drive times for the three areas.
    for (const minutes of ["21 min", "30 min", "29 min"]) expect(label).toContain(minutes);
  });

  it("prints the beach share as a percent and a missing share as — with the reason", () => {
    const html = renderComparison(["santa-monica", "sherman-oaks"]);
    const label = text(html);
    // Santa Monica: 42.2% of homes within 1,600 m of a beach → 42%.
    expect(label).toContain("42%");
    // Sherman Oaks has no beach share in the data: a dash and a reason, never 0%.
    const rowStart = html.indexOf("Homes within a mile of the beach");
    expect(rowStart).toBeGreaterThan(-1);
    const rawRow = html.slice(rowStart, html.indexOf("</tr>", rowStart));
    const row = text(rawRow);
    expect(row).toContain("—");
    expect(row).toContain("Not measured for this area");
    expect(row).not.toContain("0%");
    expect(rawRow).toContain('class="disc-cmp-cell is-missing"');
  });

  it("shows each selected lifestyle filter per area, and never calls unknown data a miss", () => {
    const filters = makeFilters({ lifestyle: ["coastal"] });
    const html = renderComparison(["santa-monica", "sherman-oaks"], filters);
    const label = text(html);
    expect(label).toContain("Your filters");
    expect(label).toContain("Coastal access");
    expect(label).toContain("✓ Met");
    expect(label).toContain("42% of homes within a mile of the beach");
    expect(label).toContain("Not measured");
    expect(html).toContain('class="disc-cmp-cell is-unknown"');
    expect(html).toContain('class="disc-cmp-cell is-met"');
    expect(label).not.toContain("Not met");
    expect(html).not.toContain("is-missed");
  });

  it("shows no filter group when no lifestyle filter is selected", () => {
    const html = renderComparison(["santa-monica", "sherman-oaks"]);
    expect(text(html)).not.toContain("Your filters");
    // The default filters prop keeps existing callers working.
    expect(comparisonRows(index.entries.slice(0, 2), makeFilters()).some((g) => g.id === "filters")).toBe(false);
  });

  it("marks a measured filter miss as 'Not met' and unknown as 'Not measured'", () => {
    const low = makeEntry({ slug: "fixture-low", name: "Fixture Low", walkability: { medianAtHomes: 8, shareWalkable: 0.2, source: "fixture" } });
    const high = makeEntry({ slug: "fixture-high", name: "Fixture High", walkability: { medianAtHomes: 16, shareWalkable: 0.9, source: "fixture" } });
    const unknown = makeEntry({ slug: "fixture-unknown", name: "Fixture Unknown", walkability: null });
    const filters = makeFilters({ lifestyle: ["walkable"] });
    const [group] = filterGroups([low, high, unknown], filters);
    expect(group.label).toBe("Your filters");
    expect(group.rows).toHaveLength(1);
    expect(group.rows[0].label).toBe("Walkable");
    const [missed, met, gap] = group.rows[0].cells;
    expect(missed).toMatchObject({ text: "Not met", state: "missed" });
    expect(missed.note).toContain("8.0 / 20 walkability");
    expect(met).toMatchObject({ text: "✓ Met", state: "met" });
    expect(met.note).toContain("16.0 / 20 walkability");
    expect(gap).toMatchObject({ text: "Not measured", state: "unknown" });
    expect(gap.state).not.toBe("missed");
    // No selected filters means no group at all.
    expect(filterGroups([low, high], makeFilters())).toEqual([]);
  });

  it("picks the city-core commute leg when every area has one", () => {
    const leg = (to: string, kind: string) => ({ to, label: to, kind, minutes: 20, km: 10 });
    const a = makeEntry({ slug: "fixture-a", commute: [leg("LAX", "airport"), leg("Downtown LA", "core")] });
    const b = makeEntry({ slug: "fixture-b", commute: [leg("LAX", "airport"), leg("Downtown LA", "core")] });
    expect(sharedCommute([a, b])).toBe("Downtown LA");
    const commute = comparisonRows([a, b])
      .flatMap((g) => g.rows)
      .find((r) => r.id === "commute");
    expect(commute?.label).toBe("Drive to Downtown LA");
    expect(commute?.cells.map((c) => c.text)).toEqual(["20 min", "20 min"]);
    // Every real area carries the core leg to Downtown LA, so the three imports resolve to it too.
    const [santaMonica, redondo, marina] = ["santa-monica", "redondo-beach", "marina-del-rey"].map(
      (slug) => index.entries.find((e) => e.slug === slug) as DiscoveryEntry,
    );
    expect(sharedCommute([santaMonica, redondo, marina])).toBe("Downtown LA");
    // Without a shared destination the row says so and never invents a drive time.
    const far = makeEntry({ slug: "fixture-far", commute: [{ to: "Fresno", label: "Fresno", kind: "core", minutes: 200, km: 300 }] });
    expect(sharedCommute([a, far])).toBeNull();
  });
});
