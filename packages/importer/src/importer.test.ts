import { describe, expect, it } from "vitest";
import { bicycleTemplate } from "@novaripple/engine";
import { assembleProjectFromTables, exportNativeJson, importNativeJson } from "./assemble.js";
import { CSV_TEMPLATES, neutralizeCsvCell, parseCsvText, toCsv } from "./csv.js";
import { previewInventoryIntelligence } from "./inventory-intelligence.js";

describe("CSV", () => {
  it("detects semicolon delimiters and decimal commas", () => {
    const parsed = parseCsvText("id;name\nA;Widget\n");
    expect(parsed.delimiter).toBe(";");
    expect(parsed.rows[0]?.name).toBe("Widget");
  });

  it("handles a UTF-8 BOM", () => {
    const parsed = parseCsvText("\uFEFFid,name\nA,Widget\n");
    expect(parsed.headers[0]).toBe("id");
  });

  it("round-trips a native project through JSON", () => {
    const project = bicycleTemplate();
    const again = importNativeJson(exportNativeJson(project));
    expect(again.ok).toBe(true);
    expect(again.project?.id).toBe(project.id);
  });

  it("rejects a malformed native document without a project", () => {
    const result = importNativeJson("{not json");
    expect(result.ok).toBe(false);
    expect(result.project).toBeUndefined();
  });

  it("assembles the downloadable CSV templates", () => {
    const preview = assembleProjectFromTables(
      [
        { type: "skus", text: CSV_TEMPLATES.skus },
        { type: "nodes", text: CSV_TEMPLATES.nodes },
        { type: "lanes", text: CSV_TEMPLATES.lanes },
        { type: "supplierOffers", text: CSV_TEMPLATES.supplierOffers },
        { type: "inventory", text: CSV_TEMPLATES.inventory },
        { type: "demand", text: CSV_TEMPLATES.demand },
        { type: "initialShipments", text: CSV_TEMPLATES.initialShipments },
      ],
      {
        id: "csv-demo",
        name: "CSV demo",
        description: "Imported",
        currency: "EUR",
        startDate: "2026-01-01",
        horizonDays: 30,
        seed: 1,
      },
    );
    expect(preview.errors).toEqual([]);
    expect(preview.ok).toBe(true);
  });
});

describe("CSV export safety", () => {
  it("neutralizes formula-like text and keeps negative numbers", () => {
    expect(neutralizeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(neutralizeCsvCell("+1+1")).toBe("'+1+1");
    expect(neutralizeCsvCell(-12.5)).toBe("-12.5");
    const csv = toCsv(["name", "delta"], [["@sum", -3]]);
    expect(csv).toContain("'@sum");
    expect(csv).toContain("-3");
  });
});

describe("Inventory Intelligence import", () => {
  const backup = {
    schemaVersion: 3,
    settings: { currency: "EUR", locale: "en-IE" },
    suppliers: [{ id: "S1", name: "North Supply", contact: "Demo Contact", email: "north@example.com" }],
    products: [
      {
        sku: "RET-001",
        name: "Reusable Water Bottle",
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
      },
      {
        sku: "OLD-001",
        name: "Archived",
        supplier: "S1",
        cost: 1,
        price: 2,
        stock: 1,
        reserved: 0,
        safety: 1,
        demand: 1,
        lead: 1,
        review: 1,
        moq: 1,
        status: "archived",
      },
    ],
  };

  it("maps stock, demand, cost, and policies and skips archived products", () => {
    const preview = previewInventoryIntelligence(backup);
    expect(preview.ok).toBe(true);
    expect(preview.skippedArchived).toBe(1);
    expect(preview.project?.skus).toHaveLength(1);
    const warehouse = preview.project?.inventory.find((row) => row.nodeId === "WH-CENTRAL");
    expect(warehouse?.onHand).toBe(33);
    expect(warehouse?.reorderPoint).toBe(20 + 8 * 5);
    expect(preview.project?.demand[0]?.lostMargin).toBeCloseTo(11.49);
    expect(JSON.stringify(preview.project)).not.toContain("north@example.com");
    expect(preview.assumptions.some((line) => /unlimited/i.test(line))).toBe(true);
  });

  it("asks the user to choose SKUs when a backup exceeds the limit", () => {
    const products = Array.from({ length: 12 }, (_, index) => ({
      ...backup.products[0],
      sku: `SKU-${index + 1}`,
      name: `Product ${index + 1}`,
      status: "active",
    }));
    const oversized = { ...backup, products };
    const waiting = previewInventoryIntelligence(oversized);
    expect(waiting.ok).toBe(false);
    expect(waiting.project).toBeUndefined();
    expect(waiting.skuChoices).toHaveLength(12);
    const chosen = previewInventoryIntelligence(oversized, ["SKU-1", "SKU-2"]);
    expect(chosen.ok).toBe(true);
    expect(chosen.project?.skus.map((sku) => sku.id)).toEqual(["SKU-1", "SKU-2"]);
  });
});
