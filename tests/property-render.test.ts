import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { PropertyPanel } from "../src/property/PropertyPanel";
import { PropertyPin } from "../src/property/PropertyPin";
import type { PropertyDetail, PropertyRecord } from "../src/property/types";
import type { PropertyPanelProps } from "../src/features/contracts";

const sold: PropertyRecord = {
  id: "closed-sale:0", listingId: "10647711946", source: "closed-sale", status: "sold",
  lon: -118.46, lat: 34.0, price: 1660000, sqft: 1049, beds: 3, kind: 0,
  address: "854 Rose Avenue", when: "Oct 2026", detail: null,
};
const bare: PropertyRecord = {
  id: "closed-sale:1", listingId: "", source: "closed-sale", status: "sold",
  lon: -118.47, lat: 34.01, price: 900000, sqft: 0, beds: 0, kind: 2,
  address: "", when: "", detail: null,
};
const active: PropertyRecord = {
  id: "active-listing:0", listingId: "10682033534", source: "active-listing", status: "for sale",
  lon: -118.45, lat: 34.02, price: 1200000, sqft: 1000, beds: 3, kind: 0,
  address: "1650 Capistrano Avenue", when: "Nov 2026", detail: null,
};

const detail: PropertyDetail = {
  fetchedAt: "2026-12-01T00:00:00Z", status: "Active", listingDate: "2026-11-02", daysOnMarket: 12,
  pricePerSqFt: 640, baths: 2, bathsText: null, yearBuilt: 1962, lotSqft: 5400, hoaFee: null,
  propertyType: "Residential", propertySubType: "Single Family Residence", remarks: "Bright and quiet.",
  photos: ["https://img.test/1.jpg"], photoCount: 8,
  agent: { name: "A. Agent", phone: "310-555-0100", office: "Office" }, schools: [],
  assessor: { assessedValue: 900000, lastSalePrice: 800000, lastSaleDate: "2019-05-01", floodZone: "X" },
};

function props(over: Partial<PropertyPanelProps>): PropertyPanelProps {
  return {
    home: sold,
    neighborhood: { slug: "venice", name: "Venice", active: [active], sales: [sold, bare] },
    detail: { status: "idle" }, sheet: "half", onSheet: () => {}, onClose: () => {},
    previousLabel: null, onPrevious: () => {}, onNext: () => {},
    orbiting: false, onOrbit: () => {}, onStreetView: () => {}, onNearby: () => {}, onNearbySearch: () => {},
    onRoute: () => {}, route: null, onSelectHome: () => {}, saved: false,
    onSave: () => {}, onShare: () => {}, fullListingUrl: null,
    ...over,
  };
}

describe("PropertyPanel", () => {
  it("never calls a closed sale available and shows the sold wording", () => {
    const html = renderToString(h(PropertyPanel, props({})));
    expect(html).toContain("Sold for");
    expect(html).not.toContain("Asking");
    expect(html).toContain("Sold");
    expect(html).toContain("854 Rose Avenue");
    expect(html).toContain("3 bd");
    expect(html).toContain("1,049 sqft");
    expect(html).toContain("house");
  });

  it("says so when the dataset has no address and omits null facts", () => {
    const html = renderToString(h(PropertyPanel, props({ home: bare })));
    expect(html).toContain("Address not in this dataset");
    // The header's facts line drops the missing size and bed count; only the type is left.
    expect(html).toContain('<p class="prop-facts">home</p>');
  });

  it("words an active listing as asking and shows no listing link without a verified URL", () => {
    const html = renderToString(h(PropertyPanel, props({ home: active })));
    expect(html).toContain("Asking");
    expect(html).toContain("For sale");
    expect(html).not.toContain("View full listing");
  });

  it("shows the listing link only when given one", () => {
    const html = renderToString(h(PropertyPanel, props({ fullListingUrl: "https://www.snaphomz.com/buy/1/prop/preview" })));
    expect(html).toContain("View full listing");
    expect(html).toContain("https://www.snaphomz.com/buy/1/prop/preview");
  });

  it("renders detail rows only when ready, and the skeleton while loading", () => {
    const loading = renderToString(h(PropertyPanel, props({ detail: { status: "loading", listingId: "1" } })));
    expect(loading).toContain("prop-skeleton");
    expect(loading).not.toContain("Year built");

    const ready = renderToString(h(PropertyPanel, props({ detail: { status: "ready", listingId: "1", detail } })));
    expect(ready).toContain("Year built");
    expect(ready).toContain("1962");
    expect(ready).toContain("Bright and quiet.");
    expect(ready).toContain("An assessment is a tax basis, not an appraisal.");
    expect(ready).toContain("https://img.test/1.jpg");

    const off = renderToString(h(PropertyPanel, props({ detail: { status: "unavailable", listingId: "1", reason: "No property API is configured, so only the cached dataset is shown." } })));
    expect(off).toContain("No property API is configured");
    expect(off).not.toContain("Year built");
  });

  it("labels an estimated route as an estimate", () => {
    const html = renderToString(
      h(
        PropertyPanel,
        props({
          route: { mode: "walking", minutes: 12, km: 0.9, basis: "estimate", label: "Grocery", updatedAt: "2026-12-01T10:00:00Z", line: [] },
        }),
      ),
    );
    expect(html).toContain("12 min");
    expect(html).toContain("Estimated from straight-line distance, not a routed drive time.");
    expect(html).toContain("Walking");
  });

  it("keeps sold comparisons in the nearby list without calling them inventory", () => {
    const html = renderToString(h(PropertyPanel, props({})));
    expect(html).toContain("1650 Capistrano Avenue");
    expect(html).toContain("For sale Nov 2026");
    expect(html).toContain("Address not in this dataset");
    expect(html).toContain("1 closed sale");
    expect(html.match(/prop-near-row/g)?.length).toBe(2);
    expect(html).toContain("1 for sale");
  });

  it("offers a custom destination search beside the nearby categories", () => {
    const html = renderToString(h(PropertyPanel, props({})));
    expect(html).toContain('aria-label="Search for a destination"');
    expect(html).toContain('placeholder="Search a place or address"');
    expect(html).toContain(">Find</button>");
  });

  it("falls back to closed sales as places to fly when the feed has no active listings", () => {
    const html = renderToString(h(PropertyPanel, props({ neighborhood: { slug: "venice", name: "Venice", active: [], sales: [sold, bare] } })));
    expect(html).toContain("Address not in this dataset");
    expect(html).toContain("2 closed sales");
  });

  it("renders each sheet state", () => {
    for (const sheet of ["collapsed", "half", "expanded"] as const) {
      const html = renderToString(h(PropertyPanel, props({ sheet })));
      expect(html).toContain(`data-sheet="${sheet}"`);
      expect(html).toContain("prop-grip");
    }
  });
});

describe("PropertyPin", () => {
  it("renders nothing without a home and a dot without a map", () => {
    expect(renderToString(h(PropertyPin, { map: null, home: null }))).toBe("");
    const html = renderToString(h(PropertyPin, { map: null, home: sold }));
    expect(html).toContain("aria-hidden=\"true\"");
    expect(html).toContain("prop-pin-dot");
    expect(html).not.toContain("polygon");
  });
});

describe("Route controls", () => {
  it("offers only destinations that exist in the dataset", () => {
    const html = renderToString(h(PropertyPanel, props({ home: sold })));
    // The destination list is behind a toggle; nothing is fetched or named until it is opened.
    // The destination list is closed: no destination is named until the reader asks for one.
    expect(html).not.toContain("1650 Capistrano Avenue</button>");
    expect(html).toContain("Route");
  });

  it("never renders a route figure without saying it is an estimate", () => {
    const html = renderToString(
      h(PropertyPanel, props({
        route: { mode: "driving", minutes: 9, km: 3.1, basis: "estimate", label: "1650 Capistrano Avenue", updatedAt: null, line: [] },
      })),
    );
    expect(html).toContain("9 min");
    expect(html).toContain("3.1 km");
    expect(html).toContain("Estimated from straight-line distance, not a routed drive time.");
    // A route without a timestamp claims none.
    expect(html).not.toContain("Updated");
  });
});
