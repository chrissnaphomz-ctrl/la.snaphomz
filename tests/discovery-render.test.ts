import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { Discovery } from "../src/discovery/Discovery";
import { Comparison } from "../src/discovery/Comparison";
import { CompareTray } from "../src/discovery/CompareTray";
import { loadDiscoveryIndex, makeFilters } from "./fixtures";
import type { Filters } from "../src/interaction/types";

const index = loadDiscoveryIndex();
const noop = () => {};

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
  });

  it("keeps the original beach and grocery house search out of verified results", () => {
    const html = render(makeFilters({budgetMax:1250000,homeType:"house",lifestyle:["coastal","grocery"]}));
    // Measured misses are filtered out; areas whose data cannot answer a selected filter remain in
    // the incomplete group and say what is missing.
    expect(html).toMatch(/\d+ verified · \d+ incomplete/);
    expect(html).toContain("Van Nuys");
    expect(html).toContain("No verified matches");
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
