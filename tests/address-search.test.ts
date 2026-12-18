import { describe, expect, it } from "vitest";
import { canOpenCandidate, candidateToRecord, type MlsCandidate } from "../src/search/client";

function listing(patch: Partial<MlsCandidate> = {}): MlsCandidate {
  return {
    listingId: "10682179209",
    status: "active",
    statusLabel: "Active",
    price: 1_899_000,
    address: { full: "1437 Hillside Dr", street: "1437 Hillside Dr", unit: null, city: "Glendale", state: "CA", zip: "91208" },
    lat: 34.178521,
    lon: -118.236111,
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
    remarks: "A real provider remark.",
    photos: [{ url: "https://example.test/home.jpg", width: 1024 }],
    photoCount: 1,
    mlsNumber: "GD-1",
    mlsBoardCode: "CRMLS",
    addressSuppressed: false,
    ...patch,
  };
}

describe("MLS address candidates", () => {
  it("turns a geocoded priced candidate into a fact-backed property record", () => {
    const record = candidateToRecord(listing());
    expect(record).toMatchObject({ id: "mls-search:10682179209", status: "for sale", price: 1_899_000, address: "1437 Hillside Dr" });
    expect(record?.detail).toMatchObject({ baths: 3, yearBuilt: 1954, photoCount: 1 });
  });

  it("does not invent the location or price needed to open a candidate", () => {
    expect(canOpenCandidate(listing({ price: null }))).toBe(false);
    expect(candidateToRecord(listing({ lat: null }))).toBeNull();
  });

  it("honors the provider's address-suppression flag", () => {
    expect(candidateToRecord(listing({ addressSuppressed: true }))?.address).toBe("");
  });
});
