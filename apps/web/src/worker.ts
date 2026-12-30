/// <reference lib="webworker" />
import {
  compareScenarios,
  recommendRecovery,
  simulateRun,
  type Project,
  type Scenario,
} from "@novaripple/engine";

export type WorkerRequest =
  | {
      id: number;
      type: "trace";
      project: Project;
      scenario: Scenario;
      runIndex: number;
    }
  | {
      id: number;
      type: "compare";
      project: Project;
      disrupted: Scenario;
      recoveries: Scenario[];
      runs: number;
    }
  | {
      id: number;
      type: "recommend";
      project: Project;
      scenario: Scenario;
      runs: number;
    };

const cancelled = new Set<number>();

self.onmessage = (event: MessageEvent<WorkerRequest | { type: "cancel"; id: number }>) => {
  const message = event.data;
  if (message.type === "cancel") {
    cancelled.add(message.id);
    return;
  }
  try {
    if (message.type === "trace") {
      const result = simulateRun(message.project, message.scenario, {
        seed: message.project.seed,
        runIndex: message.runIndex,
        includeTrace: true,
      });
      self.postMessage({ id: message.id, type: "trace", result });
      return;
    }
    if (message.type === "compare") {
      const result = compareScenarios(message.project, message.recoveries, {
        runs: message.runs,
        seed: message.project.seed,
        disruptedFrom: message.disrupted,
        onProgress: (done, total) => {
          if (cancelled.has(message.id)) throw new Error("Simulation cancelled");
          self.postMessage({ id: message.id, type: "progress", done, total });
        },
        shouldCancel: () => cancelled.has(message.id),
      });
      self.postMessage({ id: message.id, type: "compare", result });
      return;
    }
    const result = recommendRecovery(message.project, message.scenario, {
      runs: message.runs,
      seed: message.project.seed,
    });
    self.postMessage({ id: message.id, type: "recommend", result });
  } catch (error) {
    self.postMessage({
      id: message.id,
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    cancelled.delete(message.id);
  }
};
