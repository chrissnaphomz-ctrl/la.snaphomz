import { expect, test } from "@playwright/test";

test("lifestyle controls filter measured misses and combine with AND semantics", async ({ page }) => {
  await page.goto("/#/");
  const results = page.locator('[aria-label="Matching neighborhoods"]');
  await expect(results).toBeVisible();

  const row = (name: string) => results.locator("[data-disc-row]", { hasText: name });
  await expect(row("Mar Vista")).toHaveCount(1);
  await expect(row("Venice")).toHaveCount(1);

  const coastal = page.getByRole("button", { name: "Coastal access", exact: true });
  await coastal.click();
  await expect(coastal).toHaveAttribute("aria-pressed", "true");
  await expect(row("Mar Vista")).toHaveCount(0);
  await expect(row("Venice")).toHaveCount(1);

  const grocery = page.getByRole("button", { name: "Groceries nearby", exact: true });
  await grocery.click();
  await expect(grocery).toHaveAttribute("aria-pressed", "true");
  await expect(row("Venice")).toHaveCount(1);

  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(row("Mar Vista")).toHaveCount(1);
});
