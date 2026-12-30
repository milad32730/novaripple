import { LIMITS } from "./limits.js";
import { runMonteCarlo } from "./montecarlo.js";
import { requireProject } from "./validate.js";
import type {
  CandidatePlan,
  Lane,
  Project,
  RecommendationResult,
  RecoveryAction,
  Scenario,
} from "./types.js";

function downstreamOf(project: Project, startIds: string[]): Set<string> {
  const outgoing = new Map<string, string[]>();
  for (const node of project.nodes) outgoing.set(node.id, []);
  for (const lane of project.lanes) outgoing.get(lane.from)?.push(lane.to);
  const seen = new Set<string>();
  const stack = [...startIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    for (const next of outgoing.get(id) ?? []) stack.push(next);
  }
  return seen;
}

function affectedDestinations(project: Project, scenario: Scenario): Set<string> {
  const starts: string[] = [];
  for (const disruption of scenario.disruptions) {
    if (disruption.type === "supplier_outage") starts.push(disruption.supplierId);
    if (disruption.type === "cost_increase" && disruption.supplierId) starts.push(disruption.supplierId);
    if (disruption.type === "lane_closure") {
      const lane = project.lanes.find((item) => item.id === disruption.laneId);
      if (lane) starts.push(lane.to);
    }
    if (disruption.type === "lead_time_increase") {
      if (disruption.laneId) {
        const lane = project.lanes.find((item) => item.id === disruption.laneId);
        if (lane) starts.push(lane.to);
      } else {
        for (const node of project.nodes) {
          if (node.type !== "supplier") starts.push(node.id);
        }
      }
    }
    if (disruption.type === "demand_change") {
      if (disruption.customerId) starts.push(disruption.customerId);
      else {
        for (const node of project.nodes) {
          if (node.type === "customer") starts.push(node.id);
        }
      }
    }
  }
  return downstreamOf(project, starts);
}

function intervalFrom(scenario: Scenario, horizon: number): { startDay: number; endDay: number } {
  if (scenario.disruptions.length === 0) return { startDay: 1, endDay: horizon };
  const startDay = Math.min(...scenario.disruptions.map((item) => item.startDay));
  const endDay = Math.max(...scenario.disruptions.map((item) => item.endDay));
  return { startDay, endDay };
}

function nodeName(project: Project, nodeId: string): string {
  return project.nodes.find((node) => node.id === nodeId)?.name ?? nodeId;
}

function laneName(project: Project, lane: Lane): string {
  return `${nodeName(project, lane.from)} to ${nodeName(project, lane.to)}`;
}

function actionId(prefix: string, laneOrNode: string): string {
  return `${prefix}-${laneOrNode}`.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 80);
}

export function generateCandidateActions(project: Project, scenario: Scenario): { id: string; name: string; actions: RecoveryAction[] }[] {
  const affected = affectedDestinations(project, scenario);
  const { startDay, endDay } = intervalFrom(scenario, project.horizonDays);
  const candidates: { id: string; name: string; actions: RecoveryAction[] }[] = [];

  const disruptedLaneIds = new Set(
    scenario.disruptions.filter((item) => item.type === "lane_closure").map((item) => item.laneId),
  );
  const outageSuppliers = new Set(
    scenario.disruptions.filter((item) => item.type === "supplier_outage").map((item) => item.supplierId),
  );

  const viableAlternates = project.lanes.filter((lane) => {
    if (!affected.has(lane.to) && !affected.has(lane.from)) return false;
    if (disruptedLaneIds.has(lane.id)) return false;
    if (outageSuppliers.has(lane.from)) return false;
    const siblings = project.lanes.filter((other) => other.to === lane.to && other.id !== lane.id);
    return siblings.length > 0 || Boolean(lane.standby);
  });

  for (const lane of viableAlternates) {
    if (lane.standby) {
      candidates.push({
        id: actionId("activate", lane.id),
        name: lane.standby ? `Use ${nodeName(project, lane.from)}` : `Use ${laneName(project, lane)}`,
        actions: [
          {
            id: actionId("act", lane.id),
            type: "preposition_supplier",
            laneId: lane.id,
            startDay,
            endDay,
            activationCost: 250,
          },
        ],
      });
    } else {
      candidates.push({
        id: actionId("reroute", lane.id),
        name: `Prefer ${nodeName(project, lane.from)}`,
        actions: [
          {
            id: actionId("rr", lane.id),
            type: "reroute",
            laneId: lane.id,
            startDay,
            endDay,
          },
        ],
      });
    }
  }

  const expediteLanes = project.lanes.filter((lane) => affected.has(lane.to) && !disruptedLaneIds.has(lane.id) && !lane.standby);
  for (const lane of expediteLanes) {
    const surcharge = Math.max(1, lane.transportCost * 2);
    candidates.push({
      id: actionId("expedite", lane.id),
      name: `Expedite ${nodeName(project, lane.from)}`,
      actions: [
        {
          id: actionId("ex", lane.id),
          type: "expedite_lane",
          laneId: lane.id,
          reduceDays: Math.max(1, Math.min(3, lane.leadTimeDays - 1) || 1),
          surchargePerUnit: surcharge,
          startDay,
          endDay,
        },
      ],
    });
  }

  const bufferNodes = [...affected].filter((id) => {
    const node = project.nodes.find((item) => item.id === id);
    return node && node.type !== "supplier";
  }).sort();
  if (bufferNodes.length > 0) {
    for (const percent of [25, 50]) {
      candidates.push({
        id: `buffer-${percent}`,
        name: `${percent}% more buffer`,
        actions: [
          {
            id: `buf-${percent}`,
            type: "increase_buffer",
            nodeIds: bufferNodes,
            percent,
            startDay,
          },
        ],
      });
    }
  }

  candidates.sort((a, b) => a.id.localeCompare(b.id));
  return candidates.slice(0, LIMITS.recommendationStage1Candidates);
}

function rankPlans(plans: CandidatePlan[], _target: number): CandidatePlan[] {
  const meeting = plans.filter((plan) => plan.meetsTarget);
  const missing = plans.filter((plan) => !plan.meetsTarget);
  const byProfitThenId = (a: CandidatePlan, b: CandidatePlan) => {
    const profitA = a.aggregate?.meanProfit ?? Number.NEGATIVE_INFINITY;
    const profitB = b.aggregate?.meanProfit ?? Number.NEGATIVE_INFINITY;
    if (profitA !== profitB) return profitB - profitA;
    return a.id.localeCompare(b.id);
  };
  const byFillThenProfit = (a: CandidatePlan, b: CandidatePlan) => {
    const fillA = a.aggregate?.meanFillRate ?? 0;
    const fillB = b.aggregate?.meanFillRate ?? 0;
    if (fillA !== fillB) return fillB - fillA;
    return byProfitThenId(a, b);
  };
  const ordered = meeting.length > 0 ? [...meeting.sort(byProfitThenId), ...missing.sort(byFillThenProfit)] : [...plans].sort(byFillThenProfit);
  return ordered.map((plan, index) => ({ ...plan, rank: index + 1 }));
}

export function recommendRecovery(
  projectInput: Project,
  scenario: Scenario,
  options: { runs: number; seed?: number; targetFillRate?: number },
): RecommendationResult {
  const project = requireProject(projectInput);
  const seed = options.seed ?? project.seed;
  const screenRuns = Math.min(LIMITS.recommendationScreenRuns, options.runs);
  const notes = [
    "These are candidate plans generated by bounded heuristics, not guaranteed optimal solutions.",
    "Screening uses common random numbers and a reduced run count; the top plans are fully rerun.",
  ];

  const normal = runMonteCarlo(project, { id: "normal", name: "Normal", disruptions: [], recoveryActions: [] }, { runs: screenRuns, seed });
  const defaultTarget = Math.min(0.95, normal.aggregate.meanFillRate);
  const target = options.targetFillRate ?? defaultTarget;

  const stage1 = generateCandidateActions(project, scenario);
  const screened: CandidatePlan[] = [];

  const evaluate = (id: string, name: string, actions: RecoveryAction[], runs: number): CandidatePlan => {
    const result = runMonteCarlo(
      project,
      { id, name, disruptions: scenario.disruptions, recoveryActions: actions },
      { runs, seed },
    );
    return {
      id,
      name,
      actions,
      screening: runs === screenRuns ? result.aggregate : undefined,
      aggregate: result.aggregate,
      meetsTarget: result.aggregate.meanFillRate + 1e-12 >= target,
      rank: 0,
    };
  };

  screened.push(evaluate("do-nothing", "Do nothing", [], screenRuns));
  for (const candidate of stage1) {
    screened.push(evaluate(candidate.id, candidate.name, candidate.actions, screenRuns));
  }

  const routing = screened
    .filter((plan) => plan.actions.some((action) => action.type === "reroute" || action.type === "preposition_supplier"))
    .sort((a, b) => (b.aggregate?.meanFillRate ?? 0) - (a.aggregate?.meanFillRate ?? 0) || a.id.localeCompare(b.id))[0];
  const expedite = screened
    .filter((plan) => plan.actions.some((action) => action.type === "expedite_lane"))
    .sort((a, b) => (b.aggregate?.meanFillRate ?? 0) - (a.aggregate?.meanFillRate ?? 0) || a.id.localeCompare(b.id))[0];
  const buffers = screened.filter((plan) => plan.id.startsWith("buffer-"));

  const combinations: { id: string; name: string; actions: RecoveryAction[] }[] = [];
  if (routing) {
    for (const buffer of buffers) {
      combinations.push({
        id: `combo-${routing.id}-${buffer.id}`,
        name: `${routing.name} + ${buffer.name.replace("% more buffer", "% buffer")}`,
        actions: [...routing.actions, ...buffer.actions],
      });
    }
  }
  if (expedite) {
    for (const buffer of buffers) {
      combinations.push({
        id: `combo-${expedite.id}-${buffer.id}`,
        name: `${expedite.name} + ${buffer.name.replace("% more buffer", "% buffer")}`,
        actions: [...expedite.actions, ...buffer.actions],
      });
    }
  }
  for (const combo of combinations.slice(0, LIMITS.recommendationStage2Combinations)) {
    screened.push(evaluate(combo.id, combo.name, combo.actions, screenRuns));
  }

  const rankedScreen = rankPlans(screened, target);
  const finalists = rankedScreen.filter((plan) => plan.id !== "do-nothing").slice(0, LIMITS.recommendationFullRerun);
  const full: CandidatePlan[] = [evaluate("do-nothing", "Do nothing", [], options.runs)];
  for (const plan of finalists) {
    full.push(evaluate(plan.id, plan.name, plan.actions, options.runs));
  }

  return {
    targetFillRate: target,
    screenRuns,
    fullRuns: options.runs,
    seed,
    candidates: rankPlans(full, target),
    notes,
  };
}

export function defaultExpediteSurcharge(lane: Lane): number {
  return Math.max(1, lane.transportCost * 2);
}
