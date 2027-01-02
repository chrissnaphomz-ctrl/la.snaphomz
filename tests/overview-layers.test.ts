import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { AreaLegend, LayerBar } from "../src/map/OverviewHud";
import {
  NO_DATA_FILL,
  PRICE_TITLE,
  RAMP,
  areaFeatureCollection,
  areaPrice,
  fillColorExpression,
  pillLabel,
  pillLayerFilters,
  pillParts,
  pillTone,
  rampGradient,
  scaleDomain,
  sequentialColor,
} from "../src/map/overviewLayers";
import type { DiscoveryEntry, DiscoveryIndex } from "../src/discovery/types";

const discovery: DiscoveryIndex = JSON.parse(readFileSync("cities/la/data/discovery-index.json", "utf8"));

/** A minimal complete entry; each test overrides only the field it is about. */
function entry(overrides: Partial<DiscoveryEntry> = {}): DiscoveryEntry {
  return {
    slug: "test-area",
    name: "Test Area",
    region: "Test",
    tagline: null,
    center: [-118.4, 34.05],
    bounds: [[-118.5, 34.0], [-118.3, 34.1]],
    zips: [],
    builtAt: null,
    market: {
      window: null,
      daysSinceLatest: null,
      all: { count: 1, medianPrice: 1_500_000, p25Price: null, p75Price: null, medianPpsf: null, medianSqft: null, medianDom: null, medianSaleToList: null, shareOverList: null, medianYearBuilt: null },
      houses: null,
      condos: null,
      rentals: null,
      trend: null,
      paymentAtMedian: null,
    },
    inventory: { closedSales: 1, activeListings: null, activeCoverage: "unknown" },
    amenities: null,
    commute: [{ to: "Downtown LA", label: "Downtown", kind: "core", minutes: 20, km: 12 }],
    hazards: null,
    noise: null,
    walkability: null,
    census: null,
    schools: null,
    permits: null,
    sources: {},
    ...overrides,
  };
}

function withPrice(slug: string, price: number | null): DiscoveryEntry {
  return entry({ slug, market: { ...entry().market, all: { ...entry().market.all!, medianPrice: price } } });
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("area polygons from data bounds", () => {
  it("draws each area as the closed rectangle of its bounds", () => {
    const collection = areaFeatureCollection([entry()]);
    expect(collection.features).toHaveLength(1);
    const feature = collection.features[0];
    expect(feature.geometry.type).toBe("Polygon");
    expect(feature.geometry.coordinates).toEqual([[[-118.5, 34.0], [-118.3, 34.0], [-118.3, 34.1], [-118.5, 34.1], [-118.5, 34.0]]]);
    expect(feature.properties).toEqual({ slug: "test-area", name: "Test Area", price: 1_500_000 });
  });

  it("leaves an unknown price off the feature instead of writing zero", () => {
    const noPrice = entry({ market: { ...entry().market, all: null } });
    const [a] = areaFeatureCollection([noPrice]).features;
    expect("price" in a.properties).toBe(false);
    expect("commute" in a.properties).toBe(false);
    expect(a.properties.price).not.toBe(0);
    // A zero price is treated as unknown too.
    const zero = withPrice("zero", 0);
    expect("price" in areaFeatureCollection([zero]).features[0].properties).toBe(false);
  });

  it("skips a malformed or inverted rectangle rather than drawing it wrong", () => {
    const inverted = entry({ bounds: [[-118.3, 34.1], [-118.5, 34.0]] });
    const flat = entry({ bounds: [[-118.5, 34.0], [-118.5, 34.1]] });
    const missing = entry({ bounds: undefined as unknown as DiscoveryEntry["bounds"] });
    expect(areaFeatureCollection([inverted, flat, missing]).features).toHaveLength(0);
  });

  it("covers all 43 Los Angeles areas in the real discovery index", () => {
    expect(discovery.entries).toHaveLength(43);
    const collection = areaFeatureCollection(discovery.entries);
    expect(collection.features).toHaveLength(43);
    for (const feature of collection.features) {
      const ring = feature.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      expect(typeof feature.properties.price).toBe("number");
      expect("commute" in feature.properties).toBe(false);
    }
  });
});

describe("price values and domains", () => {
  it("reads the median price and treats unknown prices as null", () => {
    expect(areaPrice(entry())).toBe(1_500_000);
    expect(areaPrice(entry({ market: { ...entry().market, all: null } }))).toBeNull();
    expect(areaPrice(entry({ market: { ...entry().market, all: { ...entry().market.all!, medianPrice: null } } }))).toBeNull();
    expect(areaPrice(entry({ market: { ...entry().market, all: { ...entry().market.all!, medianPrice: Number.NaN } } }))).toBeNull();
    expect(areaPrice(withPrice("zero", 0))).toBeNull();
  });

  it("uses the real low and high median prices, ignoring areas without one", () => {
    const entries = [withPrice("a", 2_000_000), withPrice("b", null), withPrice("c", 800_000)];
    expect(scaleDomain(entries)).toEqual([800_000, 2_000_000]);
    expect(scaleDomain([withPrice("b", null)])).toBeNull();
    expect(scaleDomain([])).toBeNull();
  });

  it("matches the real index's extremes", () => {
    const prices = discovery.entries.map(areaPrice).filter((v): v is number => v !== null);
    expect(scaleDomain(discovery.entries)).toEqual([Math.min(...prices), Math.max(...prices)]);
  });
});

describe("sequential colour ramp", () => {
  it("starts at the low stop and ends at the high stop, clamping outside 0..1", () => {
    expect(sequentialColor(0)).toBe(RAMP[0]);
    expect(sequentialColor(1)).toBe(RAMP[RAMP.length - 1]);
    expect(sequentialColor(-2)).toBe(RAMP[0]);
    expect(sequentialColor(4)).toBe(RAMP[RAMP.length - 1]);
    expect(sequentialColor(Number.NaN)).toBe(RAMP[0]);
  });

  it("passes through every stop and is a valid hex colour in between", () => {
    RAMP.forEach((stop, i) => expect(sequentialColor(i / (RAMP.length - 1))).toBe(stop));
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) expect(sequentialColor(t)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("brightens monotonically from low to high so order does not rely on hue alone", () => {
    for (let i = 1; i < RAMP.length; i++) expect(luminance(RAMP[i])).toBeGreaterThan(luminance(RAMP[i - 1]));
  });

  it("paints the legend with the same stops the fills interpolate", () => {
    const gradient = rampGradient();
    expect(gradient.startsWith("linear-gradient(90deg, ")).toBe(true);
    RAMP.forEach((color, i) => expect(gradient).toContain(`${color} ${Math.round((i / (RAMP.length - 1)) * 100)}%`));
  });
});

describe("fill colour expression", () => {
  it("uses neutral slate for areas without a price and interpolates the ramp for the rest", () => {
    const expr = fillColorExpression([1_000_000, 3_000_000]);
    expect(expr[0]).toBe("case");
    expect(expr[1]).toEqual(["!", ["has", "price"]]);
    expect(expr[2]).toBe(NO_DATA_FILL);
    expect(expr[3]).toEqual([
      "interpolate", ["linear"], ["number", ["get", "price"], 1_000_000],
      1_000_000, RAMP[0],
      1_500_000, RAMP[1],
      2_000_000, RAMP[2],
      2_500_000, RAMP[3],
      3_000_000, RAMP[4],
    ]);
    // The heatmap never keys on anything but price.
    expect(JSON.stringify(expr)).not.toContain("commute");
  });

  it("falls back to the mid colour when there is no gradient to interpolate", () => {
    const expected = ["case", ["has", "price"], sequentialColor(0.5), NO_DATA_FILL];
    expect(fillColorExpression(null)).toEqual(expected);
    expect(fillColorExpression([2_000_000, 2_000_000])).toEqual(expected);
  });

  it("never paints an area without a price as zero or the low end of the ramp", () => {
    const expr = fillColorExpression([0, 3_000_000]);
    expect(expr[2]).toBe(NO_DATA_FILL);
    expect(expr[2]).not.toBe(RAMP[0]);
  });
});

describe("map marker labels", () => {
  it("shows the name and compact median price, like 'Santa Monica · $1.8M'", () => {
    expect(pillLabel("Santa Monica", 1_800_000)).toBe("Santa Monica · $1.8M");
    expect(pillLabel("Torrance", 1_020_000)).toBe("Torrance · $1.02M");
    expect(pillLabel("Gardena", 780_000)).toBe("Gardena · $780K");
  });

  it("leaves out an unknown price and never says 'incomplete'", () => {
    expect(pillLabel("Gardena", null)).toBe("Gardena");
    expect(pillLabel("Gardena", undefined)).toBe("Gardena");
    expect(pillLabel("Gardena", 0)).toBe("Gardena");
    expect(pillParts("Gardena", null)).toEqual({ name: "Gardena", price: null });
    for (const price of [null, 0, 780_000, 1_800_000]) expect(pillLabel("Gardena", price)).not.toMatch(/incomplete/i);
  });

  it("gives verified markers the lime accent and partial ones neutral slate", () => {
    expect(pillTone({ verified: true })).toBe("verified");
    expect(pillTone(null)).toBe("verified");
    expect(pillTone(undefined)).toBe("verified");
    expect(pillTone({ verified: false })).toBe("neutral");
  });
});

describe("pill layer filters", () => {
  it("shows only areas that pass the filters and moves the focused one to the highlight layer", () => {
    const { base, focus } = pillLayerFilters("venice", ["venice", "torrance"]);
    expect(base).toEqual(["all", ["in", ["get", "slug"], ["literal", ["venice", "torrance"]]], ["!=", ["get", "slug"], "venice"]]);
    expect(focus).toEqual(["==", ["get", "slug"], "venice"]);
  });

  it("draws every pill in the base layer when nothing is focused", () => {
    const { base, focus } = pillLayerFilters(null, ["venice", "torrance"]);
    expect(base).toEqual(["all", ["in", ["get", "slug"], ["literal", ["venice", "torrance"]]], ["!=", ["get", "slug"], ""]]);
    expect(focus).toEqual(["==", ["get", "slug"], ""]);
  });

  it("ignores a focus on an area the filters removed and an empty result stays empty", () => {
    const hidden = pillLayerFilters("venice", ["torrance"]);
    expect(hidden.focus).toEqual(["==", ["get", "slug"], ""]);
    expect(hidden.base).toEqual(["all", ["in", ["get", "slug"], ["literal", ["torrance"]]], ["!=", ["get", "slug"], ""]]);
    const none = pillLayerFilters(null, []);
    expect(none.base).toEqual(["all", ["in", ["get", "slug"], ["literal", []]], ["!=", ["get", "slug"], ""]]);
  });
});

describe("layer bar", () => {
  const noop = () => {};

  it("offers exactly one toggle: Price Heatmap", () => {
    const html = renderToString(h(LayerBar, { heatmap: false, onHeatmap: noop }));
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(">Price Heatmap</button>");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Map layers"');
    expect(html).not.toMatch(/3D|commute|outline/i);
  });

  it("reports its pressed state through aria-pressed", () => {
    const on = renderToString(h(LayerBar, { heatmap: true, onHeatmap: noop }));
    expect(on).toContain('aria-pressed="true"');
    expect(on).not.toContain('aria-pressed="false"');
  });
});

describe("legend wording", () => {
  it("names the price ramp", () => {
    expect(PRICE_TITLE).toBe("Median sale price");
  });

  it("shows the title, the ramp, both ends with units, the no-data key and the bounds note", () => {
    const entries = [withPrice("a", 800_000), withPrice("b", 2_000_000), withPrice("c", null)];
    const html = renderToString(h(AreaLegend, { entries }));
    expect(html).toContain("Median sale price");
    expect(html).toContain("linear-gradient(90deg");
    expect(html).toContain("$800K");
    expect(html).toContain("$2M");
    expect(html).toContain("No data · 1 area");
    expect(html).toContain("Approximate data bounds, not city limits");
    expect(html).not.toMatch(/outline/i);
  });

  it("leaves out the no-data key when every area has a price", () => {
    const html = renderToString(h(AreaLegend, { entries: [withPrice("a", 800_000), withPrice("b", 2_000_000)] }));
    expect(html).not.toContain("No data");
    expect(html).toContain("$800K");
  });

  it("says 'No data yet' when there are no discovery entries", () => {
    const html = renderToString(h(AreaLegend, { entries: [] }));
    expect(html).toContain("No data yet");
    expect(html).not.toContain("linear-gradient");
  });
});
