import { describe, expect, it } from "vitest";
import { monthName } from "../src/lib/format";

describe("monthName", () => {
  it("prints the full year so a sales period never reads as a two-day window", () => {
    expect(monthName("2025-10")).toBe("Oct 2025");
    expect(monthName("2026-10-08")).toBe("Oct 2026");
    expect(`${monthName("2025-10-15")} – ${monthName("2026-10-08")}`).toBe("Oct 2025 – Oct 2026");
  });
});
