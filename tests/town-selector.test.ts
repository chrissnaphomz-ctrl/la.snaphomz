import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { TownSelector, townGroups } from "../src/components/TownSelector";
import type { IndexEntry, Neighborhood } from "../src/types";

const index = JSON.parse(readFileSync("cities/la/data/index.json", "utf8")) as IndexEntry[];
const noop = () => {};

describe("town selector", () => {
  it("shows the chosen town's name and opens a dialog from its button", () => {
    const html = renderToString(h(TownSelector, { index, slug: "venice", name: "Venice", onPick: noop }));
    expect(html).toContain("Venice");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    // The list is only there once the button is tapped.
    expect(html).not.toContain("Choose a town");
  });

  it("groups every town by region in index order", () => {
    const groups = townGroups(index, "");
    expect(groups.flatMap((g) => g.towns)).toHaveLength(index.length);
    expect(groups.map((g) => g.region)).toEqual([...new Set(index.map((e) => e.region))]);
    expect(groups.every((g) => g.towns.every((t) => t.region === g.region))).toBe(true);
  });

  it("filters the list by town or region name and drops non-matches", () => {
    const hits = townGroups(index, "glen").flatMap((g) => g.towns.map((t) => t.name));
    expect(hits).toContain("Glendale");
    expect(hits).not.toContain("Venice");
    expect(townGroups(index, "westside").flatMap((g) => g.towns).length).toBeGreaterThan(0);
    expect(townGroups(index, "no such town")).toEqual([]);
  });
});

describe("price scope", () => {
  it("every home a town file carries lies inside that town's bounds", () => {
    for (const entry of index) {
      const data = JSON.parse(readFileSync(`cities/la/data/${entry.slug}.json`, "utf8")) as Neighborhood;
      const [[west, south], [east, north]] = data.bounds;
      for (const row of [...data.sales, ...(data.active ?? [])]) {
        expect(row[0] >= west && row[0] <= east && row[1] >= south && row[1] <= north, `${entry.slug} home outside bounds`).toBe(true);
      }
    }
  });
});
