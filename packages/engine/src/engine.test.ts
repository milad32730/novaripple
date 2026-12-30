import { describe, expect, it } from "vitest";
import { compareScenarios, runMonteCarlo } from "./montecarlo.js";
import { percentile } from "./percentiles.js";
import { recommendRecovery } from "./recommend.js";
import { drawDemand, hashKey } from "./rng.js";
import { simulateRun } from "./simulate.js";
import { bicycleTemplate, getTemplate } from "./templates.js";
import type { Project, Scenario } from "./types.js";
import { validateProject } from "./validate.js";

function twoNodeProject(): Project {
  return {
    schemaVersion: 1,
    id: "two-node",
    name: "Two node fixture",
    description: "Hand-calculated fixture",
    currency: "EUR",
    startDate: "2026-01-01",
    horizonDays: 14,
    seed: 1,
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
    inventory: [{ nodeId: "C1", skuId: "A", onHand: 8, reorderPoint: 10, orderUpTo: 20, holdingCost: 1 }],
    demand: [{ customerId: "C1", skuId: "A", meanDailyDemand: 4, variability: 0, lostMargin: 5 }],
    supplierOffers: [{ supplierId: "S1", skuId: "A", unitCost: 3, dailyCapacity: 50 }],
    initialShipments: [],
    scenarios: [],
  };
}

describe("validation", () => {
  it("accepts the bicycle template", () => {
    const result = validateProject(bicycleTemplate());
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("rejects cycles, duplicates, missing references, and negative values", () => {
    const project = twoNodeProject();
    project.lanes.push({
      ...project.lanes[0]!,
      id: "L2",
      from: "C1",
      to: "S1",
    });
    const cycle = validateProject(project);
    expect(cycle.ok).toBe(false);

    const dup = twoNodeProject();
    dup.nodes.push({ id: "S1", name: "Copy", type: "supplier" });
    expect(validateProject(dup).ok).toBe(false);

    const missing = twoNodeProject();
    missing.lanes[0]!.to = "NOPE";
    expect(validateProject(missing).ok).toBe(false);

    const negative = twoNodeProject();
    negative.inventory[0]!.onHand = -1;
    expect(validateProject(negative).ok).toBe(false);
  });
});

describe("determinism and randomness", () => {
  it("returns identical output for the same project and seed", () => {
    const project = bicycleTemplate();
    const scenario = project.scenarios[0]!;
    const a = simulateRun(project, scenario, { seed: 99, runIndex: 3, includeTrace: true });
    const b = simulateRun(project, scenario, { seed: 99, runIndex: 3, includeTrace: true });
    expect(a.metrics).toEqual(b.metrics);
    expect(a.trace).toEqual(b.trace);
  });

  it("can produce different stochastic results for different seeds", () => {
    const project = bicycleTemplate();
    const scenario = project.scenarios[0]!;
    const a = runMonteCarlo(project, scenario, { runs: 12, seed: 1 });
    const b = runMonteCarlo(project, scenario, { runs: 12, seed: 2 });
    expect(a.aggregate.meanTotalCost).not.toBe(b.aggregate.meanTotalCost);
  });

  it("hashes independently of Math.random", () => {
    expect(hashKey(1, 0, 1, "C1", "A", "demand")).toBe(hashKey(1, 0, 1, "C1", "A", "demand"));
    expect(drawDemand(1, 0, 1, "C1", "A", 4, 0)).toBe(4);
  });
});

describe("hand-calculated two-node example", () => {
  it("matches exact arrival days, costs, and lost sales", () => {
    const project = twoNodeProject();
    const result = simulateRun(project, null, { includeTrace: true, seed: 1 });
    const days = result.trace!;
    expect(days).toHaveLength(14);

    // Day 1: start 8, demand 4, end 4, order 16, arrives day 3
    expect(days[0]?.nodes[0]?.endOnHand).toBe(4);
    expect(days[0]?.dispatches[0]).toMatchObject({ quantity: 16, arrivalDay: 3 });

    // Day 2: start 4, demand 4, end 0, inbound 16 so no new order
    expect(days[1]?.nodes[0]?.endOnHand).toBe(0);
    expect(days[1]?.dispatches).toHaveLength(0);

    // Day 3: receive 16, demand 4, end 12
    expect(days[2]?.nodes[0]?.arrivals).toBe(16);
    expect(days[2]?.nodes[0]?.endOnHand).toBe(12);

    expect(result.metrics.lostUnits).toBe(0);
    expect(result.metrics.fillRate).toBe(1);
    expect(result.metrics.purchaseCost).toBeGreaterThan(0);
    expect(result.metrics.transportCost).toBeGreaterThan(0);
    expect(result.metrics.holdingCost).toBe(
      days.reduce((sum, day) => sum + (day.nodes[0]?.endOnHand ?? 0), 0),
    );
  });
});

describe("conservation and constraints", () => {
  it("conserves inventory and never goes negative or over capacity", () => {
    const project = bicycleTemplate();
    const result = simulateRun(project, project.scenarios[0]!, { includeTrace: true, seed: 7, runIndex: 1 });
    for (const day of result.trace ?? []) {
      for (const row of day.nodes) {
        const expected = row.startOnHand + row.arrivals - row.dispatched - row.fulfilled;
        expect(row.endOnHand).toBe(expected);
        expect(row.endOnHand).toBeGreaterThanOrEqual(0);
      }
      const byLane = new Map<string, number>();
      for (const dispatch of day.dispatches) {
        byLane.set(dispatch.laneId, (byLane.get(dispatch.laneId) ?? 0) + dispatch.quantity);
      }
      for (const [laneId, qty] of byLane) {
        const lane = project.lanes.find((item) => item.id === laneId);
        expect(qty).toBeLessThanOrEqual(lane?.dailyCapacity ?? 0);
      }
    }
  });

  it("dispatches nothing on a closed lane", () => {
    const project = twoNodeProject();
    const scenario: Scenario = {
      id: "closed",
      name: "Closed",
      disruptions: [{ id: "c1", type: "lane_closure", laneId: "L1", startDay: 1, endDay: 14 }],
      recoveryActions: [],
    };
    const result = simulateRun(project, scenario, { includeTrace: true });
    expect(result.trace?.every((day) => day.dispatches.length === 0)).toBe(true);
    expect(result.metrics.lostUnits).toBeGreaterThan(0);
  });

  it("treats zero demand as a 100% fill rate", () => {
    const project = twoNodeProject();
    project.demand[0]!.meanDailyDemand = 0;
    project.inventory[0]!.reorderPoint = 0;
    project.inventory[0]!.orderUpTo = 0;
    const result = simulateRun(project, null, { includeTrace: true });
    expect(result.metrics.demandOccurred).toBe(false);
    expect(result.metrics.fillRate).toBe(1);
    expect(result.trace?.every((day) => day.dispatches.length === 0)).toBe(true);
  });

  it("keeps standby lanes idle until activated", () => {
    const project = bicycleTemplate();
    const idle = simulateRun(project, null, { includeTrace: true, seed: 3 });
    const usedStandby = idle.trace?.some((day) => day.dispatches.some((item) => item.laneId === "LN-SB-RTM"));
    expect(usedStandby).toBe(false);

    const activated = simulateRun(
      project,
      {
        id: "act",
        name: "Activate",
        disruptions: [],
        recoveryActions: [
          {
            id: "p1",
            type: "preposition_supplier",
            laneId: "LN-SB-RTM",
            startDay: 1,
            endDay: 20,
            activationCost: 100,
          },
        ],
      },
      { includeTrace: true, seed: 3 },
    );
    expect(activated.metrics.activationCosts).toBe(100);
  });
});

describe("percentiles and templates", () => {
  it("uses linear interpolation", () => {
    expect(percentile([0, 10], 0.5)).toBe(5);
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 1)).toBe(4);
  });

  it("locks default bicycle demo properties", () => {
    const project = getTemplate("bicycle");
    const comparison = compareScenarios(project, [], {
      runs: 40,
      seed: project.seed,
      disruptedFrom: project.scenarios[0],
    });
    const normal = comparison.scenarios.find((row) => row.kind === "normal");
    const disrupted = comparison.scenarios.find((row) => row.kind === "disrupted");
    expect(normal?.aggregate.meanFillRate ?? 0).toBeGreaterThanOrEqual(0.97);
    expect(disrupted?.aggregate.meanFillRate ?? 1).toBeGreaterThanOrEqual(0.6);
    expect(disrupted?.aggregate.meanFillRate ?? 1).toBeLessThanOrEqual(0.85);
    expect(disrupted?.aggregate.meanProfit ?? 0).toBeLessThan(normal?.aggregate.meanProfit ?? 0);
    expect(disrupted?.aggregate.meanEconomicCost ?? 0).toBeGreaterThan(normal?.aggregate.meanEconomicCost ?? 0);
    expect(disrupted?.aggregate.meanLostRevenue ?? 0).toBeGreaterThan(normal?.aggregate.meanLostRevenue ?? 0);
  });

  it("credits ending inventory so extra buffer stock is not a pure loss", () => {
    const project = bicycleTemplate();
    const disrupted = project.scenarios[0]!;
    const buffered: Scenario = {
      ...disrupted,
      id: "buffer-50",
      name: "50% more buffer",
      recoveryActions: [
        {
          id: "buf-50",
          type: "increase_buffer",
          nodeIds: project.nodes.filter((node) => node.type !== "supplier").map((node) => node.id),
          percent: 50,
          startDay: 8,
        },
      ],
    };
    const base = simulateRun(project, disrupted, { seed: project.seed, runIndex: 0 });
    const extra = simulateRun(project, buffered, { seed: project.seed, runIndex: 0 });
    const extraPurchase = extra.metrics.purchaseCost - base.metrics.purchaseCost;
    const inventoryCredit = extra.metrics.endingInventoryValue - base.metrics.endingInventoryValue;
    expect(extraPurchase).toBeGreaterThan(1000);
    expect(inventoryCredit).toBeGreaterThan(extraPurchase * 0.4);
    expect(extra.metrics.cogs).toBeCloseTo(
      extra.metrics.openingInventoryValue + extra.metrics.purchaseCost - extra.metrics.endingInventoryValue,
      6,
    );
    expect(base.metrics.profit - extra.metrics.profit).toBeLessThan(extraPurchase * 0.7);
  });

  it("ranks candidate plans with do-nothing included", () => {
    const project = bicycleTemplate();
    const result = recommendRecovery(project, project.scenarios[0]!, { runs: 8, seed: project.seed });
    expect(result.candidates.some((plan) => plan.id === "do-nothing")).toBe(true);
    expect(result.candidates[0]?.rank).toBe(1);
    expect(result.notes[0]).toMatch(/candidate/i);
  });
});
