import { expect, test, type Page } from "@playwright/test";

async function mockAddressSearch(page: Page) {
  await page.route("**/api/mls/address-search", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        available: true,
        query: "9999 Test View Dr",
        listings: [{
          listingId: "99999999999", status: "active", statusLabel: "Active", price: 1899000,
          address: { full: "9999 Test View Dr", street: "9999 Test View Dr", unit: null, city: "Glendale", state: "CA", zip: "91208" },
          lat: 34.171111, lon: -118.251111, beds: 4, baths: 3, bathsText: null, sqft: 2520,
          lotSqft: 8000, yearBuilt: 1954, propertyType: "RESIDENTIAL", propertySubType: "Single Family Residence",
          daysOnMarket: 12, listedAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-17T00:00:00.000Z",
          remarks: "Provider supplied description.", photos: [], photoCount: 0, mlsNumber: "GD-1", mlsBoardCode: "CRMLS", addressSuppressed: false,
        }],
      }),
    });
  });
}

// The town story header keeps the MLS-only box.
async function chooseAddress(page: Page) {
  const search = page.getByRole("combobox", { name: "Search an MLS address" });
  await expect(search).toBeVisible();
  await search.fill("9999 Test View Dr");
  const option = page.getByRole("option", { name: /9999 Test View Dr/ });
  await expect(option).toBeVisible();
  await option.click();
}

// The landing panel has one unified search box: neighborhoods, regions, ZIP codes and addresses.
async function chooseLandingAddress(page: Page) {
  const search = page.getByRole("combobox", { name: "Search neighborhood, ZIP, or street address" });
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute("placeholder", "Search neighborhood, ZIP, or street address...");
  await search.fill("9999 Test View Dr");
  const option = page.getByRole("option", { name: /9999 Test View Dr/ });
  await expect(option).toBeVisible();
  await option.click();
}

async function expectHomeAndCloseUp(page: Page) {
  const panel = page.locator("[data-prop-surface]");
  await expect(panel).toHaveCount(1);
  await expect(panel).toContainText("$1,899,000");
  await expect(panel).toContainText("9999 Test View Dr");

  // Success is either the searched pin focused on the photorealistic mesh, or the same close-up on
  // MapLibre when that optional provider is unavailable. A fact panel over an unchanged area view
  // is not a successful address pick.
  await expect.poll(async () => page.evaluate(() => {
    const marker = document.querySelector('[data-listing-id="9000001"][data-focused="true"][data-property-pin="true"]');
    const camera = document.documentElement.dataset.camera?.split(",").map(Number) ?? [];
    const mapClose = camera.length >= 3 && Math.abs(camera[0] - -118.251111) < 0.002 && Math.abs(camera[1] - 34.171111) < 0.002 && camera[2] >= 17.5;
    return Boolean(marker) || mapClose;
  }), { timeout: 20_000 }).toBe(true);
}

test("hero address search presents candidates, opens the home and zooms to it", async ({ page }) => {
  await mockAddressSearch(page);

  await page.goto("/#/glendale");
  await chooseAddress(page);
  await expectHomeAndCloseUp(page);
});
test("landing-page address search enters the matching area and zooms to the home", async ({ page }) => {
  // The address control renders before the discovery index has necessarily arrived. Choosing an
  // MLS result during that window must be queued, not silently discarded.
  await page.route("**/data/discovery-index.json", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });
  await mockAddressSearch(page);

  await page.goto("/#/");
  await chooseLandingAddress(page);
  const journey = page.locator(".address-journey");
  await expect(journey).toBeVisible();
  await expect(journey).toContainText("9999 Test View Dr");
  // Address selection enters the destination area immediately; the slow movement happens in 3D.
  await expect(page).toHaveURL(/#\/glendale$/);
  await expect(journey).toContainText("Moving slowly down to the home");
  await expectHomeAndCloseUp(page);
});
