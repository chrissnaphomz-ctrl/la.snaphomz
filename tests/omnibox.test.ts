import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import {
  flattenSuggestions,
  groupSuggestions,
  SuggestionList,
  wantsAddressLookup,
  type SuggestionGroups,
} from "../src/search/Omnibox";
import type { MlsCandidate } from "../src/search/client";
import { loadDiscoveryIndex } from "./fixtures";

const index = loadDiscoveryIndex();
const entries = index.entries;
const noop = () => {};

function candidate(overrides: Partial<MlsCandidate> = {}): MlsCandidate {
  return {
    listingId: "1",
    status: "active",
    statusLabel: "Active",
    price: 1_899_000,
    address: { full: "9999 Test View Dr", street: "9999 Test View Dr", unit: null, city: "Glendale", state: "CA", zip: "91208" },
    lat: 34.17,
    lon: -118.25,
    beds: 4,
    baths: 3,
    bathsText: null,
    sqft: 2520,
    lotSqft: 8000,
    yearBuilt: 1954,
    propertyType: "RESIDENTIAL",
    propertySubType: "Single Family Residence",
    daysOnMarket: 12,
    listedAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    remarks: null,
    photos: [],
    photoCount: 0,
    mlsNumber: "GD-1",
    mlsBoardCode: "CRMLS",
    addressSuppressed: false,
    ...overrides,
  };
}

function renderList(groups: SuggestionGroups, extra: Partial<Parameters<typeof SuggestionList>[0]> = {}) {
  return renderToString(
    h(SuggestionList, {
      groups,
      addresses: [],
      addressesRequested: false,
      addressState: "idle",
      addressMessage: "",
      homeType: "any",
      activeId: null,
      canAddress: false,
      onActive: noop,
      onChoose: noop,
      ...extra,
    }),
  );
}

describe("groupSuggestions", () => {
  it("groups 'west' into neighborhoods and the Westside region, with no ZIPs", () => {
    const groups = groupSuggestions(entries, "west");
    const names = groups.neighborhoods.map((entry) => entry.name);
    expect(names).toContain("West Hollywood");
    expect(names).toContain("Westwood");
    expect(names).not.toContain("Venice");
    expect(groups.regions.map((region) => region.name)).toContain("Westside");
    expect(groups.zips).toEqual([]);
    expect(groups.zipTotal).toBe(0);
  });

  it("groups 'ven' into Venice only", () => {
    const groups = groupSuggestions(entries, "ven");
    expect(groups.neighborhoods.map((entry) => entry.name)).toEqual(["Venice"]);
    expect(groups.regions).toEqual([]);
    expect(groups.zips).toEqual([]);
  });

  it("groups '90' into ZIP codes, capped, and says how many matched in all", () => {
    const groups = groupSuggestions(entries, "90");
    expect(groups.neighborhoods).toEqual([]);
    expect(groups.regions).toEqual([]);
    expect(groups.zips).toHaveLength(5);
    expect(groups.zips[0].zip).toBe("90024");
    expect(groups.zipTotal).toBeGreaterThan(5);
  });

  it("offers the busiest neighborhoods and every region when nothing is typed", () => {
    const groups = groupSuggestions(entries, "");
    expect(groups.neighborhoods).toHaveLength(5);
    expect(groups.regions).toHaveLength(5);
    expect(groups.regions[0]).toEqual({ name: "Westside", count: 13 });
  });
});

describe("flattenSuggestions", () => {
  it("orders neighborhoods, regions, ZIPs, then only the openable addresses", () => {
    const groups = groupSuggestions(entries, "west");
    const flat = flattenSuggestions(groups, [candidate(), candidate({ listingId: "2", lat: null, lon: null })]);
    const kinds = flat.map((option) => option.kind);
    const n = groups.neighborhoods.length;
    const r = groups.regions.length;
    expect(kinds.slice(0, n).every((kind) => kind === "neighborhood")).toBe(true);
    expect(kinds.slice(n, n + r).every((kind) => kind === "region")).toBe(true);
    expect(kinds[kinds.length - 1]).toBe("address");
    expect(kinds.filter((kind) => kind === "address")).toHaveLength(1);
  });
});

describe("wantsAddressLookup", () => {
  it("only asks the MLS when the text looks like a street address", () => {
    expect(wantsAddressLookup("9999 Test View Dr")).toBe(true);
    expect(wantsAddressLookup("1234")).toBe(true);
    expect(wantsAddressLookup("west")).toBe(false);
    expect(wantsAddressLookup("venice")).toBe(false);
    expect(wantsAddressLookup("90291")).toBe(false);
    expect(wantsAddressLookup("123")).toBe(false);
  });
});

describe("SuggestionList render", () => {
  it("renders Neighborhoods and Regions group headings for 'west'", () => {
    const html = renderList(groupSuggestions(entries, "west"));
    expect(html).toContain('role="listbox"');
    expect(html).toContain('role="group" aria-labelledby="disc-omni-neighborhoods"');
    expect(html).toContain(">Neighborhoods</p>");
    expect(html).toContain('role="group" aria-labelledby="disc-omni-regions"');
    expect(html).toContain(">Regions</p>");
    expect(html).not.toContain("ZIP Codes");
    expect(html).not.toContain("Street Addresses");
    expect(html).not.toContain("disc-opt-a-");
  });

  it("renders the ZIP Codes group for '90' with the remainder note", () => {
    const html = renderList(groupSuggestions(entries, "90"));
    expect(html).toContain(">ZIP Codes</p>");
    expect(html).toContain("90024");
    expect(html).toContain("more ZIP codes");
    expect(html).not.toContain(">Neighborhoods</p>");
  });

  it("flags the active option with aria-selected and renders the addresses group", () => {
    const html = renderList(groupSuggestions(entries, "9999 test"), {
      addressesRequested: true,
      addressState: "ready",
      canAddress: true,
      activeId: "disc-opt-a-0",
      addresses: [candidate(), candidate({ listingId: "2", addressSuppressed: true, lat: null, lon: null })],
    });
    expect(html).toContain(">Street Addresses</p>");
    expect(html).toContain("9999 Test View Dr");
    expect(html).toContain("$1.9M");
    expect(html).toContain("4 bd · 2,520 sqft");
    expect(html).toContain('id="disc-opt-a-0"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("Address withheld by MLS");
    expect(html).toContain("map point unavailable");
    expect(html).toContain("disabled");
    expect(html).toContain("open it on the map");
  });

  it("says the MLS search is unavailable, or still searching, in the addresses group", () => {
    const loading = renderList(groupSuggestions(entries, "9999"), { addressesRequested: true, addressState: "loading", canAddress: true });
    expect(loading).toContain("Searching MLS addresses");
    const failed = renderList(groupSuggestions(entries, "9999"), {
      addressesRequested: true,
      addressState: "error",
      addressMessage: "Address search is not configured.",
      canAddress: true,
    });
    expect(failed).toContain("Address search is not configured.");
    expect(failed).toContain("is-error");
    const none = renderList(groupSuggestions(entries, "9999"), { addressesRequested: true, addressState: "ready", canAddress: true });
    expect(none).toContain("No MLS records matched that address.");
  });

  it("never shows an addresses heading when the request is shorter than four characters or no picker exists", () => {
    expect(renderList(groupSuggestions(entries, ""))).not.toContain("Street Addresses");
    expect(renderList(groupSuggestions(entries, "9999"), { addressesRequested: false, canAddress: false })).not.toContain("Street Addresses");
  });
});
