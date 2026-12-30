import { describe, expect, it } from "vitest";
import { simulateRun } from "./simulate.js";
import type { Project } from "./types.js";

function fixture(): Project {
  return {
    schemaVersion: 1,
    id: "overlap",
    name: "Overlap fixture",
    description: "Synthetic",
    currency: "EUR",
    startDate: "2026-01-01",
    horizonDays: 14,
    seed: 11,
    skus: [{ id: "A", name: "Part A" }],
    nodes: [
      { id: "S1", name: "Supplier", type: "supplier" },
      { id: "C1", name: "Customer", type: "customer" },
    ],
    lanes: [
      {
        id: "L1",
        from: "S1",
        to: "C1",
        skuIds: ["A"],
        leadTimeDays: 2,
        lateProbability: 0,
        maxExtraDelayDays: 0,
        dailyCapacity: 50,
        transportCost: 1,
        priority: 1,
        allocationWeight: 1,
      },
    ],
    inventory: [{ nodeId: "C1", skuId: "A", onHand: 40, reorderPoint: 4, orderUpTo: 12, holdingCost: 0 }],
    demand: [{ customerId: "C1", skuId: "A", meanDailyDemand: 4, variability: 0, lostMargin: 5 }],
    supplierOffers: [{ supplierId: "S1", skuId: "A", unitCost: 3, dailyCapacity: 50 }],
    initialShipments: [],
    scenarios: [],
  };
}

describe("overlapping disruptions", () => {
  it("multiplies overlapping demand changes", () => {
    const project = fixture();
    const result = simulateRun(
      project,
      {
        id: "d",
        name: "Demand",
        disruptions: [
          { id: "a", type: "demand_change", factor: 2, startDay: 1, endDay: 14 },
          { id: "b", type: "demand_change", customerId: "C1", factor: 1.5, startDay: 1, endDay: 14 },
        ],
        recoveryActions: [],
      },
      { includeTrace: true },
    );
    expect(result.trace?.[0]?.nodes[0]?.demand).toBe(12);
  });
});
