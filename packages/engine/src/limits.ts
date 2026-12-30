/** Documented size and computation limits for NovaRipple v1. */
export const LIMITS = {
  maxNodes: 40,
  maxLanes: 100,
  maxSkus: 10,
  minHorizonDays: 14,
  maxHorizonDays: 180,
  defaultHorizonDays: 90,
  maxMonteCarloRuns: 500,
  maxScenariosPerComparison: 10,
  maxUploadBytes: 10 * 1024 * 1024,
  /**
   * Work units = nodes × SKUs × days × runs.
   * Requests above this budget are rejected; the run count is never reduced silently.
   */
  maxWorkUnits: 5_000_000,
  maxTraceDays: 180,
  recommendationScreenRuns: 30,
  recommendationStage1Candidates: 12,
  recommendationStage2Combinations: 4,
  recommendationFullRerun: 3,
} as const;

export function workUnits(nodes: number, skus: number, days: number, runs: number): number {
  return nodes * skus * days * runs;
}

export function assertWorkBudget(nodes: number, skus: number, days: number, runs: number): void {
  const units = workUnits(nodes, skus, days, runs);
  if (units > LIMITS.maxWorkUnits) {
    throw new Error(
      `Computation budget exceeded: ${units.toLocaleString("en-US")} work units ` +
        `(nodes × SKUs × days × runs) is above the limit of ${LIMITS.maxWorkUnits.toLocaleString("en-US")}. ` +
        `Reduce the run count, shorten the horizon, or use a smaller network.`,
    );
  }
}
