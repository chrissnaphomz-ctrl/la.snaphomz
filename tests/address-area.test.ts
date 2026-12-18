import { describe, expect, it } from "vitest";
import { areaForAddress } from "../src/search/area";
import { makeEntry } from "./fixtures";

describe("landing-page address area resolution", () => {
  const west = makeEntry({
    slug: "west",
    center: [-118.5, 34],
    bounds: [[-118.6, 33.9], [-118.4, 34.1]],
  });
  const east = makeEntry({
    slug: "east",
    center: [-118.1, 34],
    bounds: [[-118.2, 33.9], [-118, 34.1]],
  });

  it("uses the area whose approximate bounds contain the address", () => {
    expect(areaForAddress([east, west], -118.52, 34.02)?.slug).toBe("west");
  });

  it("uses the nearest area when a valid address falls between approximate bounds", () => {
    expect(areaForAddress([west, east], -118.23, 34)?.slug).toBe("east");
  });

  it("does not resolve missing or invalid coordinates", () => {
    expect(areaForAddress([], -118.2, 34)).toBeNull();
    expect(areaForAddress([west], Number.NaN, 34)).toBeNull();
  });
});
