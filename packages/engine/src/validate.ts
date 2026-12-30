import { LIMITS } from "./limits.js";
import { projectSchema } from "./schema.js";
import type { Project, ValidationIssue, ValidationResult } from "./types.js";

function issue(path: string, message: string): ValidationIssue {
  return { path, message };
}

function uniqueIds(items: { id: string }[], path: string, errors: ValidationIssue[]): Set<string> {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) errors.push(issue(`${path}[${index}].id`, `Duplicate id "${item.id}"`));
    seen.add(item.id);
  });
  return seen;
}

function detectCycle(project: Project): string | null {
  const outgoing = new Map<string, string[]>();
  for (const node of project.nodes) outgoing.set(node.id, []);
  for (const lane of project.lanes) {
    outgoing.get(lane.from)?.push(lane.to);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (id: string): string | null => {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      return [...stack.slice(start), id].join(" → ");
    }
    if (visited.has(id)) return null;
    visiting.add(id);
    stack.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const cycle = dfs(next);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  };

  for (const node of project.nodes) {
    const cycle = dfs(node.id);
    if (cycle) return cycle;
  }
  return null;
}

export function topologicalNodeIds(project: Project): string[] {
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of project.nodes) {
    indegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const lane of project.lanes) {
    outgoing.get(lane.from)?.push(lane.to);
    indegree.set(lane.to, (indegree.get(lane.to) ?? 0) + 1);
  }
  const ready = project.nodes
    .map((node) => node.id)
    .filter((id) => (indegree.get(id) ?? 0) === 0)
    .sort();
  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift();
    if (!id) break;
    order.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const nextDegree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) {
        ready.push(next);
        ready.sort();
      }
    }
  }
  return order;
}

export function validateProject(input: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) {
    for (const err of parsed.error.issues) {
      errors.push(issue(err.path.join(".") || "$", err.message));
    }
    return { ok: false, errors, warnings };
  }

  const project = parsed.data as Project;
  const skuIds = uniqueIds(project.skus, "skus", errors);
  uniqueIds(project.nodes, "nodes", errors);
  uniqueIds(project.lanes, "lanes", errors);
  uniqueIds(project.scenarios, "scenarios", errors);

  const nodesById = new Map(project.nodes.map((node) => [node.id, node]));
  const lanesById = new Map(project.lanes.map((lane) => [lane.id, lane]));

  if (project.nodes.length > LIMITS.maxNodes) {
    errors.push(issue("nodes", `At most ${LIMITS.maxNodes} nodes are allowed`));
  }
  if (project.lanes.length > LIMITS.maxLanes) {
    errors.push(issue("lanes", `At most ${LIMITS.maxLanes} lanes are allowed`));
  }
  if (project.skus.length > LIMITS.maxSkus) {
    errors.push(issue("skus", `At most ${LIMITS.maxSkus} SKUs are allowed`));
  }

  project.lanes.forEach((lane, index) => {
    const from = nodesById.get(lane.from);
    const to = nodesById.get(lane.to);
    if (!from) errors.push(issue(`lanes[${index}].from`, `Unknown node "${lane.from}"`));
    if (!to) errors.push(issue(`lanes[${index}].to`, `Unknown node "${lane.to}"`));
    if (from?.type === "customer") {
      errors.push(issue(`lanes[${index}].from`, "Customers cannot have outgoing lanes"));
    }
    if (to?.type === "supplier") {
      errors.push(issue(`lanes[${index}].to`, "Suppliers cannot have incoming lanes"));
    }
    if (lane.from === lane.to) {
      errors.push(issue(`lanes[${index}]`, "A lane cannot start and end at the same node"));
    }
    const skuSeen = new Set<string>();
    lane.skuIds.forEach((skuId, skuIndex) => {
      if (!skuIds.has(skuId)) {
        errors.push(issue(`lanes[${index}].skuIds[${skuIndex}]`, `Unknown SKU "${skuId}"`));
      }
      if (skuSeen.has(skuId)) {
        errors.push(issue(`lanes[${index}].skuIds[${skuIndex}]`, `Duplicate SKU "${skuId}" on lane`));
      }
      skuSeen.add(skuId);
    });
  });

  const inventoryKeys = new Set<string>();
  project.inventory.forEach((row, index) => {
    const node = nodesById.get(row.nodeId);
    if (!node) errors.push(issue(`inventory[${index}].nodeId`, `Unknown node "${row.nodeId}"`));
    if (node?.type === "supplier") {
      errors.push(issue(`inventory[${index}].nodeId`, "Suppliers do not hold inventory records"));
    }
    if (!skuIds.has(row.skuId)) {
      errors.push(issue(`inventory[${index}].skuId`, `Unknown SKU "${row.skuId}"`));
    }
    if (row.orderUpTo < row.reorderPoint) {
      errors.push(issue(`inventory[${index}].orderUpTo`, "Order-up-to must be at least the reorder point"));
    }
    const key = `${row.nodeId}::${row.skuId}`;
    if (inventoryKeys.has(key)) {
      errors.push(issue(`inventory[${index}]`, `Duplicate inventory record for ${row.nodeId} / ${row.skuId}`));
    }
    inventoryKeys.add(key);
  });

  const demandKeys = new Set<string>();
  project.demand.forEach((row, index) => {
    const node = nodesById.get(row.customerId);
    if (!node) errors.push(issue(`demand[${index}].customerId`, `Unknown node "${row.customerId}"`));
    if (node && node.type !== "customer") {
      errors.push(issue(`demand[${index}].customerId`, "Demand may exist only at customer nodes"));
    }
    if (!skuIds.has(row.skuId)) {
      errors.push(issue(`demand[${index}].skuId`, `Unknown SKU "${row.skuId}"`));
    }
    if (!inventoryKeys.has(`${row.customerId}::${row.skuId}`)) {
      errors.push(
        issue(
          `demand[${index}]`,
          `Customer ${row.customerId} needs an inventory record for SKU ${row.skuId} before demand can be served`,
        ),
      );
    }
    const key = `${row.customerId}::${row.skuId}`;
    if (demandKeys.has(key)) {
      errors.push(issue(`demand[${index}]`, `Duplicate demand record for ${row.customerId} / ${row.skuId}`));
    }
    demandKeys.add(key);
  });

  const offerKeys = new Set<string>();
  project.supplierOffers.forEach((row, index) => {
    const node = nodesById.get(row.supplierId);
    if (!node) errors.push(issue(`supplierOffers[${index}].supplierId`, `Unknown node "${row.supplierId}"`));
    if (node && node.type !== "supplier") {
      errors.push(issue(`supplierOffers[${index}].supplierId`, "Offers belong to supplier nodes"));
    }
    if (!skuIds.has(row.skuId)) {
      errors.push(issue(`supplierOffers[${index}].skuId`, `Unknown SKU "${row.skuId}"`));
    }
    const key = `${row.supplierId}::${row.skuId}`;
    if (offerKeys.has(key)) {
      errors.push(issue(`supplierOffers[${index}]`, `Duplicate offer for ${row.supplierId} / ${row.skuId}`));
    }
    offerKeys.add(key);
  });

  project.initialShipments.forEach((row, index) => {
    const lane = lanesById.get(row.laneId);
    if (!lane) errors.push(issue(`initialShipments[${index}].laneId`, `Unknown lane "${row.laneId}"`));
    if (!skuIds.has(row.skuId)) {
      errors.push(issue(`initialShipments[${index}].skuId`, `Unknown SKU "${row.skuId}"`));
    }
    if (lane && !lane.skuIds.includes(row.skuId)) {
      errors.push(issue(`initialShipments[${index}].skuId`, `Lane ${row.laneId} does not support SKU ${row.skuId}`));
    }
    if (row.arrivalDay > project.horizonDays) {
      warnings.push(
        issue(
          `initialShipments[${index}].arrivalDay`,
          `Arrival day ${row.arrivalDay} is after the horizon and will not be received`,
        ),
      );
    }
  });

  project.scenarios.forEach((scenario, sIndex) => {
    uniqueIds(scenario.disruptions, `scenarios[${sIndex}].disruptions`, errors);
    uniqueIds(scenario.recoveryActions, `scenarios[${sIndex}].recoveryActions`, errors);
    scenario.disruptions.forEach((disruption, dIndex) => {
      const path = `scenarios[${sIndex}].disruptions[${dIndex}]`;
      if (disruption.endDay < disruption.startDay) {
        errors.push(issue(path, "Disruption end day must be on or after the start day"));
      }
      if (disruption.startDay > project.horizonDays) {
        warnings.push(issue(path, "Disruption starts after the horizon and has no effect"));
      }
      if (disruption.type === "supplier_outage") {
        const node = nodesById.get(disruption.supplierId);
        if (!node) errors.push(issue(`${path}.supplierId`, `Unknown supplier "${disruption.supplierId}"`));
        else if (node.type !== "supplier") {
          errors.push(issue(`${path}.supplierId`, "Supplier outage must target a supplier"));
        }
      }
      if (disruption.type === "lane_closure" && !lanesById.has(disruption.laneId)) {
        errors.push(issue(`${path}.laneId`, `Unknown lane "${disruption.laneId}"`));
      }
      if (disruption.type === "lead_time_increase" && disruption.laneId && !lanesById.has(disruption.laneId)) {
        errors.push(issue(`${path}.laneId`, `Unknown lane "${disruption.laneId}"`));
      }
      if (disruption.type === "demand_change" && disruption.customerId) {
        const node = nodesById.get(disruption.customerId);
        if (!node) errors.push(issue(`${path}.customerId`, `Unknown customer "${disruption.customerId}"`));
        else if (node.type !== "customer") {
          errors.push(issue(`${path}.customerId`, "Demand change must target a customer"));
        }
      }
      if (disruption.type === "cost_increase" && disruption.supplierId) {
        const node = nodesById.get(disruption.supplierId);
        if (!node) errors.push(issue(`${path}.supplierId`, `Unknown supplier "${disruption.supplierId}"`));
        else if (node.type !== "supplier") {
          errors.push(issue(`${path}.supplierId`, "Cost increase must target a supplier"));
        }
      }
    });

    const preferredByDay = new Map<string, string>();
    scenario.recoveryActions.forEach((action, aIndex) => {
      const path = `scenarios[${sIndex}].recoveryActions[${aIndex}]`;
      if ("endDay" in action && action.endDay < action.startDay) {
        errors.push(issue(path, "Action end day must be on or after the start day"));
      }
      if (action.type === "reroute" || action.type === "expedite_lane" || action.type === "preposition_supplier") {
        const lane = lanesById.get(action.laneId);
        if (!lane) errors.push(issue(`${path}.laneId`, `Unknown lane "${action.laneId}"`));
        if (action.type === "preposition_supplier" && lane && !lane.standby) {
          errors.push(issue(`${path}.laneId`, "Pre-positioning requires a lane marked standby"));
        }
        if ((action.type === "reroute" || action.type === "preposition_supplier") && lane) {
          for (let day = action.startDay; day <= action.endDay; day += 1) {
            const key = `${lane.to}::${day}`;
            const previous = preferredByDay.get(key);
            if (previous && previous !== lane.id) {
              warnings.push(
                issue(
                  path,
                  `Preferred-lane conflict at ${lane.to} on day ${day}: later action "${action.id}" wins over "${previous}"`,
                ),
              );
            }
            preferredByDay.set(key, lane.id);
          }
        }
      }
      if (action.type === "increase_buffer") {
        action.nodeIds.forEach((nodeId, nIndex) => {
          const node = nodesById.get(nodeId);
          if (!node) errors.push(issue(`${path}.nodeIds[${nIndex}]`, `Unknown node "${nodeId}"`));
          else if (node.type === "supplier") {
            errors.push(issue(`${path}.nodeIds[${nIndex}]`, "Buffer stock applies to warehouses and customers"));
          }
        });
      }
      if (action.type === "emergency_shipment") {
        const lane = lanesById.get(action.laneId);
        if (!lane) errors.push(issue(`${path}.laneId`, `Unknown lane "${action.laneId}"`));
        if (!skuIds.has(action.skuId)) errors.push(issue(`${path}.skuId`, `Unknown SKU "${action.skuId}"`));
        if (lane && !lane.skuIds.includes(action.skuId)) {
          errors.push(issue(`${path}.skuId`, `Lane ${action.laneId} does not support SKU ${action.skuId}`));
        }
      }
    });
  });

  const cycle = detectCycle(project);
  if (cycle) errors.push(issue("lanes", `Network must be a directed acyclic graph; cycle: ${cycle}`));
  if (topologicalNodeIds(project).length !== project.nodes.length && !cycle) {
    errors.push(issue("lanes", "Network could not be ordered topologically"));
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    project: errors.length === 0 ? project : undefined,
  };
}

export function requireProject(input: unknown): Project {
  const result = validateProject(input);
  if (!result.ok || !result.project) {
    const detail = result.errors.map((item) => `${item.path}: ${item.message}`).join("; ");
    throw new Error(`Invalid project: ${detail}`);
  }
  return result.project;
}
