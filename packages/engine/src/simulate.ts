import { drawDemand, drawLeadTimeExtra } from "./rng.js";
import { requireProject, topologicalNodeIds } from "./validate.js";
import type {
  DayDispatch,
  DayNodeState,
  DaySummary,
  DayTrace,
  Disruption,
  Lane,
  NodeMetrics,
  Project,
  RecoveryAction,
  RunMetrics,
  Scenario,
  SimulateOptions,
  SimulationRunResult,
  SkuMetrics,
} from "./types.js";

interface Shipment {
  laneId: string;
  skuId: string;
  quantity: number;
  arrivalDay: number;
  destinationId: string;
  unitCost: number;
}

interface LaneDayState {
  remainingCapacity: number;
}

function key2(a: string, b: string): string {
  return `${a}::${b}`;
}

function inInterval(day: number, start: number, end: number): boolean {
  return day >= start && day <= end;
}

function emptyScenario(): Scenario {
  return { id: "normal", name: "Normal", disruptions: [], recoveryActions: [] };
}

function demandFactor(disruptions: Disruption[], customerId: string, day: number): number {
  let factor = 1;
  for (const disruption of disruptions) {
    if (disruption.type !== "demand_change") continue;
    if (!inInterval(day, disruption.startDay, disruption.endDay)) continue;
    if (disruption.customerId && disruption.customerId !== customerId) continue;
    factor *= disruption.factor;
  }
  return factor;
}

function costFactor(disruptions: Disruption[], supplierId: string, day: number): number {
  let factor = 1;
  for (const disruption of disruptions) {
    if (disruption.type !== "cost_increase") continue;
    if (!inInterval(day, disruption.startDay, disruption.endDay)) continue;
    if (disruption.supplierId && disruption.supplierId !== supplierId) continue;
    factor *= disruption.factor;
  }
  return factor;
}

function leadTimeIncrease(disruptions: Disruption[], laneId: string, day: number): number {
  let extra = 0;
  for (const disruption of disruptions) {
    if (disruption.type !== "lead_time_increase") continue;
    if (!inInterval(day, disruption.startDay, disruption.endDay)) continue;
    if (disruption.laneId && disruption.laneId !== laneId) continue;
    extra += disruption.extraDays;
  }
  return extra;
}

function supplierOut(disruptions: Disruption[], supplierId: string, day: number): boolean {
  return disruptions.some(
    (disruption) =>
      disruption.type === "supplier_outage" &&
      disruption.supplierId === supplierId &&
      inInterval(day, disruption.startDay, disruption.endDay),
  );
}

function laneClosed(disruptions: Disruption[], laneId: string, day: number): boolean {
  return disruptions.some(
    (disruption) =>
      disruption.type === "lane_closure" &&
      disruption.laneId === laneId &&
      inInterval(day, disruption.startDay, disruption.endDay),
  );
}

function bufferPercent(actions: RecoveryAction[], nodeId: string, day: number): number {
  let percent = 0;
  for (const action of actions) {
    if (action.type !== "increase_buffer") continue;
    if (day < action.startDay) continue;
    if (!action.nodeIds.includes(nodeId)) continue;
    percent = Math.max(percent, action.percent);
  }
  return percent;
}

function preferredLane(actions: RecoveryAction[], destinationId: string, day: number, lanes: Lane[]): string | null {
  let winner: string | null = null;
  for (const action of actions) {
    if (action.type !== "reroute" && action.type !== "preposition_supplier") continue;
    if (!inInterval(day, action.startDay, action.endDay)) continue;
    const lane = lanes.find((item) => item.id === action.laneId);
    if (!lane || lane.to !== destinationId) continue;
    winner = lane.id;
  }
  return winner;
}

function standbyActive(actions: RecoveryAction[], laneId: string, day: number): boolean {
  return actions.some(
    (action) =>
      action.type === "preposition_supplier" &&
      action.laneId === laneId &&
      inInterval(day, action.startDay, action.endDay),
  );
}

function expediteFor(actions: RecoveryAction[], laneId: string, day: number): { reduceDays: number; surcharge: number } {
  let reduceDays = 0;
  let surcharge = 0;
  for (const action of actions) {
    if (action.type !== "expedite_lane") continue;
    if (action.laneId !== laneId) continue;
    if (!inInterval(day, action.startDay, action.endDay)) continue;
    reduceDays += action.reduceDays;
    surcharge += action.surchargePerUnit;
  }
  return { reduceDays, surcharge };
}

function largestRemainder(
  total: number,
  items: { id: string; weight: number }[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (total <= 0 || items.length === 0) {
    for (const item of items) result.set(item.id, 0);
    return result;
  }
  const weightSum = items.reduce((sum, item) => sum + item.weight, 0);
  if (weightSum <= 0) {
    for (const item of items) result.set(item.id, 0);
    return result;
  }
  const rows = items.map((item) => {
    const exact = (total * item.weight) / weightSum;
    const floored = Math.floor(exact);
    return { id: item.id, floored, remainder: exact - floored };
  });
  let assigned = rows.reduce((sum, row) => sum + row.floored, 0);
  rows.sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.id.localeCompare(b.id);
  });
  let leftover = total - assigned;
  for (const row of rows) {
    if (leftover <= 0) break;
    row.floored += 1;
    leftover -= 1;
    assigned += 1;
  }
  for (const row of rows) result.set(row.id, row.floored);
  return result;
}

export function simulateRun(
  projectInput: Project,
  scenarioInput: Scenario | null,
  options: SimulateOptions = {},
): SimulationRunResult {
  const project = requireProject(projectInput);
  const scenario = scenarioInput ?? emptyScenario();
  const seed = options.seed ?? project.seed;
  const runIndex = options.runIndex ?? 0;
  const includeTrace = options.includeTrace ?? false;

  const nodesById = new Map(project.nodes.map((node) => [node.id, node]));
  const lanesById = new Map(project.lanes.map((lane) => [lane.id, lane]));
  const inventoryByKey = new Map(project.inventory.map((row) => [key2(row.nodeId, row.skuId), row]));
  const offerByKey = new Map(project.supplierOffers.map((row) => [key2(row.supplierId, row.skuId), row]));
  const order = topologicalNodeIds(project);
  const stockingNodes = order.filter((id) => nodesById.get(id)?.type !== "supplier");

  const onHand = new Map<string, number>();
  for (const row of project.inventory) onHand.set(key2(row.nodeId, row.skuId), row.onHand);

  const baselineCost = new Map<string, number>();
  for (const offer of project.supplierOffers) {
    const current = baselineCost.get(offer.skuId);
    baselineCost.set(offer.skuId, current === undefined ? offer.unitCost : Math.min(current, offer.unitCost));
  }
  const unitCostOf = new Map<string, number>();
  for (const row of project.inventory) {
    unitCostOf.set(key2(row.nodeId, row.skuId), baselineCost.get(row.skuId) ?? 0);
  }

  const shipments: Shipment[] = [];
  for (const initial of project.initialShipments) {
    const lane = lanesById.get(initial.laneId);
    if (!lane) continue;
    shipments.push({
      laneId: initial.laneId,
      skuId: initial.skuId,
      quantity: initial.quantity,
      arrivalDay: initial.arrivalDay,
      destinationId: lane.to,
      unitCost: initial.acquisitionCost ?? baselineCost.get(initial.skuId) ?? 0,
    });
  }

  const inventoryValue = () => {
    let total = 0;
    for (const [stockKey, qty] of onHand) total += qty * (unitCostOf.get(stockKey) ?? 0);
    for (const shipment of shipments) total += shipment.quantity * shipment.unitCost;
    return total;
  };
  const openingInventoryValue = inventoryValue();

  const skuMetrics = new Map<string, SkuMetrics>();
  for (const sku of project.skus) {
    skuMetrics.set(sku.id, { skuId: sku.id, demand: 0, fulfilled: 0, lost: 0, lostMargin: 0 });
  }
  const nodeLost = new Map<string, number>();
  const nodeStockoutDays = new Map<string, number>();
  for (const node of project.nodes) {
    nodeLost.set(node.id, 0);
    nodeStockoutDays.set(node.id, 0);
  }

  let purchaseCost = 0;
  let transportCost = 0;
  let expeditingSurcharges = 0;
  let activationCosts = 0;
  let holdingCost = 0;
  let lostMargin = 0;
  let revenue = 0;
  let lostRevenue = 0;
  const referenceCost = new Map<string, number>();
  for (const offer of project.supplierOffers) {
    referenceCost.set(offer.skuId, Math.max(referenceCost.get(offer.skuId) ?? 0, offer.unitCost));
  }
  const sellingPrice = (demand: (typeof project.demand)[number]) =>
    demand.unitPrice ?? demand.lostMargin + (referenceCost.get(demand.skuId) ?? 0);
  let demandUnits = 0;
  let fulfilledUnits = 0;
  let lostUnits = 0;
  let stockoutDays = 0;
  let firstStockoutDay: number | null = null;
  const activated = new Set<string>();
  const trace: DayTrace[] = [];
  const daily: DaySummary[] = [];

  const incomingQty = (nodeId: string, skuId: string): number => {
    let total = 0;
    for (const shipment of shipments) {
      if (shipment.destinationId === nodeId && shipment.skuId === skuId) total += shipment.quantity;
    }
    return total;
  };

  for (let day = 1; day <= project.horizonDays; day += 1) {
    const startOnHand = new Map(onHand);
    const arrivalsToday = new Map<string, number>();
    const dispatchedToday = new Map<string, number>();
    const demandToday = new Map<string, number>();
    const fulfilledToday = new Map<string, number>();
    const lostToday = new Map<string, number>();
    const dayDispatches: DayDispatch[] = [];

    for (const action of scenario.recoveryActions) {
      if (action.type !== "preposition_supplier") continue;
      if (action.startDay !== day) continue;
      if (activated.has(action.id)) continue;
      activated.add(action.id);
      activationCosts += action.activationCost ?? 0;
    }

    // 1. Receive shipments
    const remainingShipments: Shipment[] = [];
    for (const shipment of shipments) {
      if (shipment.arrivalDay === day) {
        const stockKey = key2(shipment.destinationId, shipment.skuId);
        if (inventoryByKey.has(stockKey)) {
          const previousQty = onHand.get(stockKey) ?? 0;
          const previousCost = unitCostOf.get(stockKey) ?? shipment.unitCost;
          const nextQty = previousQty + shipment.quantity;
          onHand.set(stockKey, nextQty);
          unitCostOf.set(
            stockKey,
            nextQty <= 0 ? shipment.unitCost : (previousQty * previousCost + shipment.quantity * shipment.unitCost) / nextQty,
          );
          arrivalsToday.set(stockKey, (arrivalsToday.get(stockKey) ?? 0) + shipment.quantity);
        }
      } else if (shipment.arrivalDay > day) {
        remainingShipments.push(shipment);
      }
    }
    shipments.length = 0;
    shipments.push(...remainingShipments);

    // 2. Serve demand
    let dayUnmet = 0;
    let dayCustomerStockout = false;
    const customerStockoutToday = new Set<string>();
    for (const demand of project.demand) {
      const stockKey = key2(demand.customerId, demand.skuId);
      if (!inventoryByKey.has(stockKey)) continue;
      const factor = demandFactor(scenario.disruptions, demand.customerId, day);
      const drawn = drawDemand(
        seed,
        runIndex,
        day,
        demand.customerId,
        demand.skuId,
        demand.meanDailyDemand * factor,
        demand.variability,
      );
      const available = onHand.get(stockKey) ?? 0;
      const fulfilled = Math.min(available, drawn);
      const lost = drawn - fulfilled;
      onHand.set(stockKey, available - fulfilled);
      demandToday.set(stockKey, drawn);
      fulfilledToday.set(stockKey, fulfilled);
      lostToday.set(stockKey, lost);
      demandUnits += drawn;
      fulfilledUnits += fulfilled;
      lostUnits += lost;
      lostMargin += lost * demand.lostMargin;
      const price = sellingPrice(demand);
      revenue += fulfilled * price;
      lostRevenue += lost * price;
      const sku = skuMetrics.get(demand.skuId);
      if (sku) {
        sku.demand += drawn;
        sku.fulfilled += fulfilled;
        sku.lost += lost;
        sku.lostMargin += lost * demand.lostMargin;
      }
      if (lost > 0) {
        dayUnmet += lost;
        dayCustomerStockout = true;
        customerStockoutToday.add(demand.customerId);
        nodeLost.set(demand.customerId, (nodeLost.get(demand.customerId) ?? 0) + lost);
      }
    }
    for (const customerId of customerStockoutToday) {
      nodeStockoutDays.set(customerId, (nodeStockoutDays.get(customerId) ?? 0) + 1);
    }
    if (dayCustomerStockout) {
      stockoutDays += 1;
      if (firstStockoutDay === null) firstStockoutDay = day;
    }

    const laneState = new Map<string, LaneDayState>();
    for (const lane of project.lanes) {
      laneState.set(lane.id, { remainingCapacity: lane.dailyCapacity });
    }
    const supplierRemaining = new Map<string, number>();
    for (const offer of project.supplierOffers) {
      supplierRemaining.set(key2(offer.supplierId, offer.skuId), offer.dailyCapacity);
    }

    const laneUsable = (lane: Lane): boolean => {
      if (laneClosed(scenario.disruptions, lane.id, day)) return false;
      if (lane.standby && !standbyActive(scenario.recoveryActions, lane.id, day)) return false;
      const source = nodesById.get(lane.from);
      if (source?.type === "supplier" && supplierOut(scenario.disruptions, source.id, day)) return false;
      return true;
    };

    const sourceAvailable = (lane: Lane, skuId: string): number => {
      const source = nodesById.get(lane.from);
      if (!source) return 0;
      if (source.type === "supplier") {
        return supplierRemaining.get(key2(source.id, skuId)) ?? 0;
      }
      if (!inventoryByKey.has(key2(source.id, skuId))) return 0;
      return onHand.get(key2(source.id, skuId)) ?? 0;
    };

    const dispatchOnLane = (
      lane: Lane,
      skuId: string,
      requested: number,
      emergency: boolean,
    ): number => {
      if (requested <= 0) return 0;
      if (!lane.skuIds.includes(skuId)) return 0;
      if (!laneUsable(lane)) return 0;
      const state = laneState.get(lane.id);
      if (!state) return 0;
      const available = sourceAvailable(lane, skuId);
      const qty = Math.max(0, Math.floor(Math.min(requested, state.remainingCapacity, available)));
      if (qty <= 0) return 0;

      const source = nodesById.get(lane.from);
      if (!source) return 0;
      let shippedUnitCost = 0;
      if (source.type === "supplier") {
        const offerKey = key2(source.id, skuId);
        supplierRemaining.set(offerKey, (supplierRemaining.get(offerKey) ?? 0) - qty);
        const offer = offerByKey.get(offerKey);
        shippedUnitCost = (offer?.unitCost ?? 0) * costFactor(scenario.disruptions, source.id, day);
        purchaseCost += qty * shippedUnitCost;
      } else {
        const stockKey = key2(source.id, skuId);
        shippedUnitCost = unitCostOf.get(stockKey) ?? baselineCost.get(skuId) ?? 0;
        onHand.set(stockKey, (onHand.get(stockKey) ?? 0) - qty);
        dispatchedToday.set(stockKey, (dispatchedToday.get(stockKey) ?? 0) + qty);
      }
      state.remainingCapacity -= qty;
      transportCost += qty * lane.transportCost;

      const extraLate = drawLeadTimeExtra(
        seed,
        runIndex,
        day,
        lane.id,
        skuId,
        lane.lateProbability,
        lane.maxExtraDelayDays,
      );
      const expedite = expediteFor(scenario.recoveryActions, lane.id, day);
      expeditingSurcharges += qty * expedite.surcharge;
      const resulting =
        lane.leadTimeDays + extraLate + leadTimeIncrease(scenario.disruptions, lane.id, day) - expedite.reduceDays;
      const arrivalDay = day + Math.max(1, resulting);
      shipments.push({
        laneId: lane.id,
        skuId,
        quantity: qty,
        arrivalDay,
        destinationId: lane.to,
        unitCost: shippedUnitCost,
      });
      dayDispatches.push({ laneId: lane.id, skuId, quantity: qty, arrivalDay, emergency });
      return qty;
    };

    const allocateRequest = (nodeId: string, skuId: string, request: number): void => {
      let remaining = Math.floor(request);
      if (remaining <= 0) return;
      const preferred = preferredLane(scenario.recoveryActions, nodeId, day, project.lanes);
      const incoming = project.lanes.filter((lane) => lane.to === nodeId && lane.skuIds.includes(skuId) && laneUsable(lane));
      incoming.sort((a, b) => {
        const aPref = a.id === preferred ? 0 : 1;
        const bPref = b.id === preferred ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.id.localeCompare(b.id);
      });

      const groups: Lane[][] = [];
      for (const lane of incoming) {
        const last = groups[groups.length - 1];
        const lastLane = last?.[0];
        const sameGroup =
          lastLane &&
          ((preferred && lastLane.id === preferred && lane.id === preferred) ||
            ((!preferred || lastLane.id !== preferred) &&
              (!preferred || lane.id !== preferred) &&
              lastLane.priority === lane.priority));
        if (sameGroup && last) last.push(lane);
        else groups.push([lane]);
      }

      for (const group of groups) {
        if (remaining <= 0) break;
        let guard = 0;
        while (remaining > 0 && guard < 32) {
          guard += 1;
          const open = group.filter((lane) => {
            const cap = laneState.get(lane.id)?.remainingCapacity ?? 0;
            return cap > 0 && sourceAvailable(lane, skuId) > 0;
          });
          if (open.length === 0) break;
          const split = largestRemainder(
            remaining,
            open.map((lane) => ({ id: lane.id, weight: lane.allocationWeight })),
          );
          let moved = 0;
          for (const lane of open) {
            const want = split.get(lane.id) ?? 0;
            const sent = dispatchOnLane(lane, skuId, want, false);
            moved += sent;
            remaining -= sent;
          }
          if (moved === 0) {
            // Caps blocked the proportional split; try each remaining lane greedily.
            for (const lane of open) {
              if (remaining <= 0) break;
              const sent = dispatchOnLane(lane, skuId, remaining, false);
              remaining -= sent;
              moved += sent;
            }
            if (moved === 0) break;
          }
        }
      }
    };

    // 3–4. Emergency shipments, then replenishment, in stable topological order
    for (const action of scenario.recoveryActions) {
      if (action.type !== "emergency_shipment" || action.day !== day) continue;
      const lane = lanesById.get(action.laneId);
      if (!lane) continue;
      dispatchOnLane(lane, action.skuId, Math.floor(action.quantity), true);
    }

    for (const nodeId of stockingNodes) {
      for (const sku of project.skus) {
        const stockKey = key2(nodeId, sku.id);
        const policy = inventoryByKey.get(stockKey);
        if (!policy) continue;
        const percent = bufferPercent(scenario.recoveryActions, nodeId, day);
        const reorder = Math.ceil(policy.reorderPoint * (1 + percent / 100));
        const orderUpTo = Math.ceil(policy.orderUpTo * (1 + percent / 100));
        const position = (onHand.get(stockKey) ?? 0) + incomingQty(nodeId, sku.id);
        if (position > reorder) continue;
        const request = Math.max(0, Math.ceil(orderUpTo - position));
        if (request <= 0) continue;
        allocateRequest(nodeId, sku.id, request);
      }
    }

    // 5. Close the day
    let dayInventory = 0;
    const dayNodes: DayNodeState[] = [];
    for (const nodeId of stockingNodes) {
      for (const sku of project.skus) {
        const stockKey = key2(nodeId, sku.id);
        const policy = inventoryByKey.get(stockKey);
        if (!policy) continue;
        const end = onHand.get(stockKey) ?? 0;
        if (end < 0) {
          throw new Error(`Negative stock at ${nodeId} / ${sku.id} on day ${day}`);
        }
        holdingCost += end * policy.holdingCost;
        dayInventory += end;
        if (includeTrace) {
          dayNodes.push({
            nodeId,
            skuId: sku.id,
            startOnHand: startOnHand.get(stockKey) ?? 0,
            arrivals: arrivalsToday.get(stockKey) ?? 0,
            dispatched: dispatchedToday.get(stockKey) ?? 0,
            demand: demandToday.get(stockKey) ?? 0,
            fulfilled: fulfilledToday.get(stockKey) ?? 0,
            lost: lostToday.get(stockKey) ?? 0,
            endOnHand: end,
            incoming: incomingQty(nodeId, sku.id),
          });
        }
      }
    }

    daily.push({
      day,
      totalInventory: dayInventory,
      unmetDemand: dayUnmet,
      customerStockout: dayCustomerStockout,
    });
    if (includeTrace) {
      trace.push({
        day,
        nodes: dayNodes,
        dispatches: dayDispatches,
        unmetDemand: dayUnmet,
        totalInventory: dayInventory,
        customerStockout: dayCustomerStockout,
      });
    }
  }

  const fillRate = demandUnits === 0 ? 1 : fulfilledUnits / demandUnits;
  const endingInventoryValue = inventoryValue();
  const cogs = openingInventoryValue + purchaseCost - endingInventoryValue;
  const operatingCost = cogs + transportCost + expeditingSurcharges + activationCosts + holdingCost;
  const byNode: NodeMetrics[] = project.nodes
    .filter((node) => node.type === "customer")
    .map((node) => ({
      nodeId: node.id,
      lostUnits: nodeLost.get(node.id) ?? 0,
      stockoutDays: nodeStockoutDays.get(node.id) ?? 0,
    }));

  const metrics: RunMetrics = {
    fillRate,
    demandOccurred: demandUnits > 0,
    demandUnits,
    fulfilledUnits,
    lostUnits,
    lostMargin,
    revenue,
    lostRevenue,
    purchaseCost,
    transportCost,
    expeditingSurcharges,
    activationCosts,
    holdingCost,
    totalCost:
      purchaseCost + transportCost + expeditingSurcharges + activationCosts + holdingCost + lostMargin,
    cogs,
    openingInventoryValue,
    endingInventoryValue,
    economicCost: operatingCost + lostRevenue,
    profit: revenue - operatingCost,
    stockoutDays,
    firstStockoutDay,
    bySku: [...skuMetrics.values()],
    byNode,
  };

  return {
    runIndex,
    metrics,
    daily,
    trace: includeTrace ? trace : undefined,
  };
}

export function normalScenario(): Scenario {
  return emptyScenario();
}

export function disruptedScenario(base: Scenario): Scenario {
  return {
    id: `${base.id}-disrupted`,
    name: `${base.name} (no recovery)`,
    disruptions: base.disruptions,
    recoveryActions: [],
  };
}
