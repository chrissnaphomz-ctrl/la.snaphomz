/**
 * The dataset's tuples, the detail client, and the honesty rules that keep them apart.
 * Maps to SnapHomz_Implementation/05-property/HOMES.md and the "Missing active data or provider
 * outage" row of 07-qa/ACCEPTANCE.md.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeToRecords, findRecord, parseRecordId, saleMonth, salesToRecords, type RawHome } from "../src/property/records";
import { fetchDetail } from "../src/property/detail";

const sales: RawHome[] = [
  [-118.46, 34.0, 1660000, 1049, 0, 3, 0, "10647711946", "854 Rose Avenue"],
  [-118.47, 34.01, 900000, 800, 1, 2, 3, "", ""],
];
const active: RawHome[] = [[-118.45, 34.02, 1200000, 1000, 0, 3, -1, "10682033534", "1650 Capistrano Avenue"]];
const neighborhood = { market: { window: { to: "2026-10" } }, sales, active };

describe("records", () => {
  it("keeps closed sales sold and active listings for sale", () => {
    expect(salesToRecords(neighborhood).map((r) => r.status)).toEqual(["sold", "sold"]);
    expect(activeToRecords(neighborhood).map((r) => r.status)).toEqual(["for sale"]);
  });

  it("ids are source:index and round-trip", () => {
    expect(salesToRecords(neighborhood)[0].id).toBe("closed-sale:0");
    expect(activeToRecords(neighborhood)[0].id).toBe("active-listing:0");
    expect(parseRecordId("closed-sale:12")).toEqual({ source: "closed-sale", index: 12 });
    expect(parseRecordId("active-listing:0")).toEqual({ source: "active-listing", index: 0 });
    expect(parseRecordId("nonsense")).toBeNull();
    expect(parseRecordId("closed-sale:-1")).toBeNull();
    expect(parseRecordId("other:3")).toBeNull();
  });

  it("computes the month from the window end, forwards and backwards", () => {
    expect(saleMonth("2026-10", 0)).toBe("Oct 2026");
    expect(saleMonth("2026-10", 3)).toBe("Jul 2026");
    expect(saleMonth("2026-10", -1)).toBe("Nov 2026");
    expect(saleMonth("", 1)).toBe("");
  });

  it("carries blank listing ids and addresses as blanks, never invented", () => {
    const [, bare] = salesToRecords(neighborhood);
    expect(bare.listingId).toBe("");
    expect(bare.address).toBe("");
    expect(bare.detail).toBeNull();
  });

  it("treats an absent active list as no homes, not as unknown homes", () => {
    expect(activeToRecords({ market: neighborhood.market, sales })).toEqual([]);
  });

  it("finds a record by id and returns null for an unknown one", () => {
    const records = salesToRecords(neighborhood);
    expect(findRecord(records, "closed-sale:1")?.price).toBe(900000);
    expect(findRecord(records, "closed-sale:9")).toBeNull();
  });
});

describe("fetchDetail without a property API", () => {
  it("asks the same origin for detail, which the dev server forwards to RealEstateAPI", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await fetchDetail("10647711946");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toBe("/api/mls/detail?id=10647711946");
    spy.mockRestore();
  });
});

describe("fetchDetail with a property API", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_PROPERTY_API", "https://api.example.test");
  });

  it("refuses an answer that names a different home", async () => {
    const { fetchDetail: fresh } = await import("../src/property/detail");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { listingId: 999, property: { bathroomsTotal: 2 } } }), { status: 200 }),
    );
    const answer = await fresh("111");
    expect(answer.status).toBe("unavailable");
    spy.mockRestore();
  });

  it("normalises a matching answer, drops what it lacks, and caches it", async () => {
    const { fetchDetail: fresh } = await import("../src/property/detail");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            listingId: 222,
            standardStatus: "Active",
            daysOnMarket: 12,
            pricePerSqFt: 640,
            property: { bathroomsTotal: 2, yearBuilt: 1962, lotSizeSquareFeet: 5400 },
            media: { photosCount: "8", photosList: [{ midRes: "https://img.test/1.jpg" }] },
            publicRemarks: "Bright and quiet.",
            assessor: { assessedValue: 900000, floodZone: "X" },
          },
        }),
        { status: 200 },
      ),
    );
    const answer = await fresh("222");
    expect(answer.status).toBe("ready");
    if (answer.status !== "ready") return;
    expect(answer.detail.baths).toBe(2);
    expect(answer.detail.yearBuilt).toBe(1962);
    expect(answer.detail.photos).toEqual(["https://img.test/1.jpg"]);
    expect(answer.detail.photoCount).toBe(8);
    expect(answer.detail.remarks).toBe("Bright and quiet.");
    expect(answer.detail.assessor?.assessedValue).toBe(900000);
    // Not in the answer, so null — the panel drops the row rather than inventing one.
    expect(answer.detail.agent).toBeNull();
    expect(answer.detail.schools).toEqual([]);
    const again = await fresh("222");
    expect(again.status).toBe("ready");
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("aborts cleanly and caches nothing", async () => {
    const { fetchDetail: fresh, hasCachedDetail } = await import("../src/property/detail");
    const controller = new AbortController();
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const pending = fresh("333", controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(hasCachedDetail("333")).toBe(false);
    spy.mockRestore();
  });

  it("reports an HTTP failure as unavailable, not as a blank listing", async () => {
    const { fetchDetail: fresh } = await import("../src/property/detail");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 503 }));
    const answer = await fresh("444");
    expect(answer.status).toBe("unavailable");
    if (answer.status === "unavailable") expect(answer.reason).toContain("503");
    spy.mockRestore();
  });
});
