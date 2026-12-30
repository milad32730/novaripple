import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("demo disruption, comparison, plan, export, persistence", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "NovaRipple" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Close the main supplier" }).click();
  await page.getByLabel("Monte Carlo runs").fill("12");
  await page.getByRole("button", { name: "Compare scenarios" }).click();
  await expect(page.getByText("Disrupted")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Generate recovery plans" }).click();
  await expect(page.getByText("Candidate recovery plans")).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Apply" }).first().click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save" }).click();
  const download = await downloadPromise;
  const path = join(tmpdir(), "novaripple-export.json");
  await download.saveAs(path);
  await page.getByRole("button", { name: "Import" }).click();
  await page.getByLabel("Upload project files").setInputFiles(path);
  await expect(page.getByText("Preview ready")).toBeVisible();
  await page.getByRole("button", { name: "Replace project" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "NovaRipple" })).toBeVisible();
  await expect(page.getByText("Overseas factory closed")).toBeVisible();
});

test("invalid import leaves the project unchanged", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Skip" }).click();
  const before = await page.getByLabel("Project selector").inputValue();
  const bad = join(tmpdir(), "bad-novaripple.json");
  writeFileSync(bad, JSON.stringify({ schemaVersion: 1, name: "broken" }));
  await page.getByRole("button", { name: "Import" }).click();
  await page.getByLabel("Upload project files").setInputFiles(bad);
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByLabel("Project selector")).toHaveValue(before);
});

test("main screen has no serious accessibility violations", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Skip" }).click();
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
  expect(serious).toEqual([]);
});

test("inventory intelligence import lets the user choose SKUs", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Skip" }).click();
  const products = Array.from({ length: 12 }, (_, index) => ({
    sku: `SKU-${index + 1}`,
    name: `Product ${index + 1}`,
    supplier: "S1",
    cost: 8.5,
    price: 19.99,
    stock: 35,
    reserved: 2,
    safety: 20,
    demand: 8,
    lead: 5,
    review: 7,
    moq: 1,
    status: "active",
  }));
  const backupPath = join(tmpdir(), "ii-oversized.json");
  writeFileSync(
    backupPath,
    JSON.stringify({
      schemaVersion: 3,
      settings: { currency: "EUR" },
      suppliers: [{ id: "S1", name: "North Supply" }],
      products,
    }),
  );
  await page.getByRole("button", { name: "Import" }).click();
  await page.getByLabel("Upload project files").setInputFiles(backupPath);
  await expect(page.getByText("Choose up to 10 SKUs")).toBeVisible();
  await page.getByRole("checkbox", { name: "SKU-12 · Product 12" }).uncheck();
  await page.getByRole("checkbox", { name: "SKU-11 · Product 11" }).uncheck();
  await page.getByRole("button", { name: "Preview selected SKUs" }).click();
  await expect(page.getByText("Preview ready: Imported Inventory Intelligence backup")).toBeVisible();
  await expect(page.getByText("· 10 SKUs")).toBeVisible();
  await page.getByRole("button", { name: "Replace project" }).click();
  await expect(page.getByLabel("Project selector")).toHaveValue("imported-inventory-intelligence");
});

test("mobile viewport smoke", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Close the main supplier" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare scenarios" })).toBeVisible();
});
