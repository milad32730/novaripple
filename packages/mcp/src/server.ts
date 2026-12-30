#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  LIMITS,
  compareScenarios,
  getTemplate,
  listTemplates,
  recommendRecovery,
  requireProject,
  runMonteCarlo,
  simulateRun,
  validateProject,
  type Project,
  type Scenario,
} from "@novaripple/engine";
import * as z from "zod/v4";

function textResult(payload: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    isError,
  };
}

function parseProject(input: unknown): Project {
  return requireProject(input);
}

function scenarioById(project: Project, scenarioId?: string): Scenario {
  if (!scenarioId) {
    return project.scenarios[0] ?? { id: "normal", name: "Normal", disruptions: [], recoveryActions: [] };
  }
  const found = project.scenarios.find((scenario) => scenario.id === scenarioId);
  if (!found) throw new Error(`Unknown scenario "${scenarioId}"`);
  return found;
}

function capTrace<T>(trace: T[] | undefined, includeTrace: boolean | undefined): T[] | undefined {
  if (!includeTrace || !trace) return undefined;
  return trace.slice(0, LIMITS.maxTraceDays);
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "novaripple", version: "1.0.0" });

  server.registerTool(
    "list_templates",
    {
      description: "List the synthetic NovaRipple demonstration templates.",
      inputSchema: z.object({}),
    },
    async () => textResult({ templates: listTemplates(), note: "All bundled templates are synthetic." }),
  );

  server.registerTool(
    "get_template",
    {
      description: "Return one synthetic template project by id: bicycle, seasonal, or single.",
      inputSchema: z.object({
        id: z.enum(["bicycle", "seasonal", "single"]),
      }),
    },
    async ({ id }) => textResult(getTemplate(id)),
  );

  server.registerTool(
    "validate_project",
    {
      description: "Validate a NovaRipple project document against schemaVersion 1 and network rules.",
      inputSchema: z.object({
        project: z.unknown(),
      }),
    },
    async ({ project }) => {
      const result = validateProject(project);
      return textResult(
        { ok: result.ok, errors: result.errors, warnings: result.warnings },
        !result.ok,
      );
    },
  );

  server.registerTool(
    "run_simulation",
    {
      description:
        "Run a Monte Carlo simulation for one scenario. Returns aggregate metrics. Daily traces are omitted unless includeTrace is true.",
      inputSchema: z.object({
        project: z.unknown(),
        scenarioId: z.string().optional(),
        runs: z.number().int().min(1).max(LIMITS.maxMonteCarloRuns).default(50),
        seed: z.number().int().min(0).max(0xffff_ffff).optional(),
        includeTrace: z.boolean().optional(),
      }),
    },
    async ({ project, scenarioId, runs, seed, includeTrace }) => {
      try {
        const parsed = parseProject(project);
        const scenario = scenarioById(parsed, scenarioId);
        const result = runMonteCarlo(parsed, scenario, { runs, seed: seed ?? parsed.seed });
        const trace = includeTrace
          ? capTrace(simulateRun(parsed, scenario, { seed: seed ?? parsed.seed, includeTrace: true }).trace, true)
          : undefined;
        return textResult({
          scenarioId: scenario.id,
          seed: seed ?? parsed.seed,
          runs,
          aggregate: result.aggregate,
          sampleMetrics: result.sample,
          trace,
          assumptions: "Results are simulation estimates under the supplied project assumptions.",
        });
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : String(error) }, true);
      }
    },
  );

  server.registerTool(
    "compare_scenarios",
    {
      description:
        "Compare normal operation, the disrupted case, and optional recovery scenarios using common random numbers.",
      inputSchema: z.object({
        project: z.unknown(),
        disruptedScenarioId: z.string().optional(),
        recoveryScenarioIds: z.array(z.string()).max(LIMITS.maxScenariosPerComparison - 2).optional(),
        runs: z.number().int().min(1).max(LIMITS.maxMonteCarloRuns).default(50),
        seed: z.number().int().min(0).max(0xffff_ffff).optional(),
      }),
    },
    async ({ project, disruptedScenarioId, recoveryScenarioIds, runs, seed }) => {
      try {
        const parsed = parseProject(project);
        const disrupted = scenarioById(parsed, disruptedScenarioId);
        const recoveries = (recoveryScenarioIds ?? [])
          .map((id) => parsed.scenarios.find((scenario) => scenario.id === id))
          .filter((scenario): scenario is Scenario => Boolean(scenario));
        const result = compareScenarios(parsed, recoveries, {
          runs,
          seed: seed ?? parsed.seed,
          disruptedFrom: disrupted,
        });
        return textResult({
          ...result,
          displayedTrace: undefined,
          assumptions: "Results are simulation estimates. Deltas use paired per-run differences.",
        });
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : String(error) }, true);
      }
    },
  );

  server.registerTool(
    "recommend_recovery",
    {
      description:
        "Generate and rank candidate recovery plans. These are heuristics, not guaranteed optimal solutions. The server never places orders.",
      inputSchema: z.object({
        project: z.unknown(),
        scenarioId: z.string().optional(),
        runs: z.number().int().min(1).max(LIMITS.maxMonteCarloRuns).default(50),
        seed: z.number().int().min(0).max(0xffff_ffff).optional(),
        targetFillRate: z.number().min(0).max(1).optional(),
      }),
    },
    async ({ project, scenarioId, runs, seed, targetFillRate }) => {
      try {
        const parsed = parseProject(project);
        const scenario = scenarioById(parsed, scenarioId);
        const result = recommendRecovery(parsed, scenario, {
          runs,
          seed: seed ?? parsed.seed,
          targetFillRate,
        });
        return textResult(result);
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : String(error) }, true);
      }
    },
  );

  return server;
}

void serveStdio(createServer);
console.error("NovaRipple MCP server running on stdio. Simulation only; no orders are placed.");
