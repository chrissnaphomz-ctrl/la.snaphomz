import { describe, expect, it } from "vitest";
import { DetailSession, type DetailFetcher } from "../src/property/useProperty";
import type { DetailState, PropertyDetail, PropertyRecord } from "../src/property/types";

const home = (id: string, listingId: string): PropertyRecord => ({
  id, listingId, source: "active-listing", status: "for sale",
  lon: 0, lat: 0, price: 1, sqft: 1, beds: 1, kind: 0, address: "", when: "", detail: null,
});

const detailFor = (listingId: string): PropertyDetail => ({
  fetchedAt: "2026-12-01T00:00:00Z", status: "Active", listingDate: null, daysOnMarket: null,
  pricePerSqFt: null, baths: null, bathsText: null, yearBuilt: null, lotSqft: null, hoaFee: null,
  propertyType: null, propertySubType: null, remarks: `detail ${listingId}`, photos: [], photoCount: 0,
  agent: null, schools: [], assessor: null,
});

/** A fetcher whose answers are released by hand, so the order of arrival can be controlled. */
function manual(): { fetcher: DetailFetcher; release: (listingId: string) => void; asked: string[]; aborted: string[] } {
  const pending = new Map<string, (value: Awaited<ReturnType<DetailFetcher>>) => void>();
  const asked: string[] = [];
  const aborted: string[] = [];
  const fetcher: DetailFetcher = (listingId, signal) => {
    asked.push(listingId);
    signal.addEventListener("abort", () => aborted.push(listingId));
    return new Promise((resolve) => pending.set(listingId, resolve));
  };
  const release = (listingId: string) => {
    pending.get(listingId)?.({ status: "ready", listingId, detail: detailFor(listingId) });
  };
  return { fetcher, release, asked, aborted };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("DetailSession", () => {
  it("select A then B with a delayed A answer: only B's detail is ever shown", async () => {
    const { fetcher, release, asked, aborted } = manual();
    const session = new DetailSession(fetcher);
    const seen: DetailState[] = [];
    const report = (state: DetailState) => seen.push(state);

    session.open(home("a", "AAA"), report);
    expect(seen.at(-1)).toEqual({ status: "loading", listingId: "AAA" });

    session.open(home("b", "BBB"), report);
    expect(aborted).toEqual(["AAA"]);
    expect(seen.at(-1)).toEqual({ status: "loading", listingId: "BBB" });

    // A answers late, after B was opened: it must change nothing.
    release("AAA");
    await tick();
    expect(seen.some((s) => s.status === "ready" && s.listingId === "AAA")).toBe(false);

    release("BBB");
    await tick();
    const ready = seen.filter((s) => s.status === "ready");
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ status: "ready", listingId: "BBB" });
    expect(asked).toEqual(["AAA", "BBB"]);
  });

  it("answers out of order still resolve to the newest home only", async () => {
    const { fetcher, release } = manual();
    const session = new DetailSession(fetcher);
    const seen: DetailState[] = [];
    session.open(home("a", "AAA"), (s) => seen.push(s));
    session.open(home("b", "BBB"), (s) => seen.push(s));
    release("BBB");
    await tick();
    release("AAA");
    await tick();
    const ready = seen.filter((s) => s.status === "ready");
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ listingId: "BBB" });
  });

  it("makes no request for a home without a listing id, and says why", () => {
    const { fetcher, asked } = manual();
    const session = new DetailSession(fetcher);
    const seen: DetailState[] = [];
    session.open(home("a", ""), (s) => seen.push(s));
    expect(asked).toEqual([]);
    expect(seen.at(-1)).toMatchObject({ status: "unavailable" });
    expect((seen.at(-1) as { reason: string }).reason).toContain("no listing id");
  });

  it("reports idle when the home closes", () => {
    const { fetcher } = manual();
    const session = new DetailSession(fetcher);
    const seen: DetailState[] = [];
    session.open(home("a", "AAA"), (s) => seen.push(s));
    session.open(null, (s) => seen.push(s));
    expect(seen.at(-1)).toEqual({ status: "idle" });
  });

  it("uses a detail the record already carries without a request", () => {
    const { fetcher, asked } = manual();
    const session = new DetailSession(fetcher);
    const seen: DetailState[] = [];
    const withDetail = { ...home("a", "AAA"), detail: detailFor("AAA") };
    session.open(withDetail, (s) => seen.push(s));
    expect(asked).toEqual([]);
    expect(seen.at(-1)).toMatchObject({ status: "ready", listingId: "AAA" });
  });
});
