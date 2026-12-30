import { assertWorkBudget, LIMITS } from "./limits.js";
import { mean, percentile } from "./percentiles.js";
import { disruptedScenario, normalScenario, simulateRun } from "./simulate.js";
import { requireProject } from "./validate.js";
import type {
  AggregateMetrics,
  ComparisonResult,
  MonteCarloOptions,
  PairedComparison,
  PercentileBand,
  Project,
  RunMetrics,
  Scenario,
  ScenarioAggregate,
} from "./types.js";

function emptyBands(days: number): { inventory: number[][]; unmet: number[][] } {
  return {
    inventory: Array.from({ length: days }, () => []),
    unmet: Array.from({ length: days }, () => []),
  };
}

function bandsFrom(samples: number[][]): PercentileBand[] {
  return samples.map((values) => ({
    p10: percentile(values, 0.1),
    p50: percentile(values, 0.5),
    p90: percentile(values, 0.9),
  }));
}

export function aggregateRuns(metrics: RunMetrics[], dailyInventory: number[][], dailyUnmet: number[][]): AggregateMetrics {
  const costs = metrics.map((row) => row.totalCost);
  const economic = metrics.map((row) => row.economicCost);
  const profits = metrics.map((row) => row.profit);
  const fills = metrics.map((row) => row.fillRate);
  const stockouts = metrics.filter((row) => row.stockoutDays > 0).length;
  return {
    runs: metrics.length,
    meanTotalCost: mean(costs),
    p10TotalCost: percentile(costs, 0.1),
    p50TotalCost: percentile(costs, 0.5),
    p90TotalCost: percentile(costs, 0.9),
    meanEconomicCost: mean(economic),
    p10EconomicCost: percentile(economic, 0.1),
    p50EconomicCost: percentile(economic, 0.5),
    p90EconomicCost: percentile(economic, 0.9),
    meanProfit: mean(profits),
    p10Profit: percentile(profits, 0.1),
    p50Profit: percentile(profits, 0.5),
    p90Profit: percentile(profits, 0.9),
    meanRevenue: mean(metrics.map((row) => row.revenue)),
    meanLostRevenue: mean(metrics.map((row) => row.lostRevenue)),
    meanFillRate: mean(fills),
    p10FillRate: percentile(fills, 0.1),
    stockoutProbability: metrics.length === 0 ? 0 : stockouts / metrics.length,
    meanLostUnits: mean(metrics.map((row) => row.lostUnits)),
    meanLostMargin: mean(metrics.map((row) => row.lostMargin)),
    meanPurchaseCost: mean(metrics.map((row) => row.purchaseCost)),
    meanTransportCost: mean(metrics.map((row) => row.transportCost)),
    meanExpeditingSurcharges: mean(metrics.map((row) => row.expeditingSurcharges)),
    meanActivationCosts: mean(metrics.map((row) => row.activationCosts)),
    meanHoldingCost: mean(metrics.map((row) => row.holdingCost)),
    meanStockoutDays: mean(metrics.map((row) => row.stockoutDays)),
    dailyInventory: bandsFrom(dailyInventory),
    dailyUnmetDemand: bandsFrom(dailyUnmet),
  };
}

export function runMonteCarlo(
  projectInput: Project,
  scenario: Scenario,
  options: MonteCarloOptions,
): { aggregate: AggregateMetrics; runs: RunMetrics[]; displayedTrace: ReturnType<typeof simulateRun>["trace"]; sample: RunMetrics } {
  const project = requireProject(projectInput);
  const runs = options.runs;
  if (!Number.isInteger(runs) || runs < 1 || runs > LIMITS.maxMonteCarloRuns) {
    throw new Error(`Run count must be an integer from 1 to ${LIMITS.maxMonteCarloRuns}`);
  }
  assertWorkBudget(project.nodes.length, project.skus.length, project.horizonDays, runs);
  const seed = options.seed ?? project.seed;
  const displayed = options.displayedRunIndex ?? 0;
  const metrics: RunMetrics[] = [];
  const daily = emptyBands(project.horizonDays);
  let displayedTrace: ReturnType<typeof simulateRun>["trace"];
  let sample: RunMetrics | undefined;

  for (let runIndex = 0; runIndex < runs; runIndex += 1) {
    if (options.shouldCancel?.()) {
      throw new Error("Simulation cancelled");
    }
    const result = simulateRun(project, scenario, {
      seed,
      runIndex,
      includeTrace: runIndex === displayed,
    });
    metrics.push(result.metrics);
    if (runIndex === displayed) {
      sample = result.metrics;
      displayedTrace = result.trace;
    }
    result.daily.forEach((day, index) => {
      daily.inventory[index]?.push(day.totalInventory);
      daily.unmet[index]?.push(day.unmetDemand);
    });
    options.onProgress?.(runIndex + 1, runs);
  }

  if (!sample) throw new Error("Monte Carlo produced no runs");
  return {
    aggregate: aggregateRuns(metrics, daily.inventory, daily.unmet),
    runs: metrics,
    displayedTrace,
    sample,
  };
}

function paired(plan: RunMetrics[], disrupted: RunMetrics[], normal: RunMetrics[]): PairedComparison {
  const n = Math.min(plan.length, disrupted.length, normal.length);
  let savings = 0;
  let cheaper = 0;
  let fillVsDisrupted = 0;
  let fillVsNormal = 0;
  let costVsNormal = 0;
  let costVsDisrupted = 0;
  for (let i = 0; i < n; i += 1) {
    const p = plan[i];
    const d = disrupted[i];
    const base = normal[i];
    if (!p || !d || !base) continue;
    const save = p.profit - d.profit;
    savings += save;
    if (p.profit > d.profit) cheaper += 1;
    fillVsDisrupted += p.fillRate - d.fillRate;
    fillVsNormal += p.fillRate - base.fillRate;
    costVsNormal += p.economicCost - base.economicCost;
    costVsDisrupted += p.economicCost - d.economicCost;
  }
  return {
    meanSavingsVsDisrupted: n === 0 ? 0 : savings / n,
    shareCheaperThanDisrupted: n === 0 ? 0 : cheaper / n,
    meanFillRateDeltaVsDisrupted: n === 0 ? 0 : fillVsDisrupted / n,
    meanFillRateDeltaVsNormal: n === 0 ? 0 : fillVsNormal / n,
    meanCostDeltaVsNormal: n === 0 ? 0 : costVsNormal / n,
    meanCostDeltaVsDisrupted: n === 0 ? 0 : costVsDisrupted / n,
  };
}

export function compareScenarios(
  projectInput: Project,
  recoveryScenarios: Scenario[],
  options: MonteCarloOptions & { disruptedFrom?: Scenario },
): ComparisonResult {
  const project = requireProject(projectInput);
  if (recoveryScenarios.length + 2 > LIMITS.maxScenariosPerComparison) {
    throw new Error(`A comparison may include at most ${LIMITS.maxScenariosPerComparison} scenarios`);
  }
  const source = options.disruptedFrom ?? recoveryScenarios[0] ?? project.scenarios[0];
  const disruptions = source?.disruptions ?? [];
  const normal = normalScenario();
  const disrupted: Scenario = {
    id: "disrupted",
    name: "Disrupted",
    disruptions,
    recoveryActions: [],
  };

  const normalRun = runMonteCarlo(project, normal, options);
  const disruptedRun = runMonteCarlo(project, disrupted, options);
  const scenarios: ScenarioAggregate[] = [
    {
      scenarioId: "normal",
      scenarioName: "Normal",
      kind: "normal",
      aggregate: normalRun.aggregate,
      sampleMetrics: normalRun.sample,
    },
    {
      scenarioId: "disrupted",
      scenarioName: "Disrupted",
      kind: "disrupted",
      aggregate: disruptedRun.aggregate,
      sampleMetrics: disruptedRun.sample,
      paired: paired(disruptedRun.runs, disruptedRun.runs, normalRun.runs),
    },
  ];

  for (const scenario of recoveryScenarios) {
    const withDisruptions: Scenario = {
      ...scenario,
      disruptions: scenario.disruptions.length > 0 ? scenario.disruptions : disruptions,
    };
    const result = runMonteCarlo(project, withDisruptions, options);
    scenarios.push({
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      kind: "recovery",
      aggregate: result.aggregate,
      sampleMetrics: result.sample,
      paired: paired(result.runs, disruptedRun.runs, normalRun.runs),
    });
  }

  const displayedScenarioId = recoveryScenarios[0]?.id ?? "disrupted";
  const displayedTrace = disruptedRun.displayedTrace ?? [];

  return {
    seed: options.seed ?? project.seed,
    runs: options.runs,
    horizonDays: project.horizonDays,
    currency: project.currency,
    displayedRunIndex: options.displayedRunIndex ?? 0,
    scenarios,
    displayedTrace,
    displayedScenarioId,
  };
}

export { disruptedScenario };
