#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import {
  compareScenarios,
  getTemplate,
  recommendRecovery,
  requireProject,
  runMonteCarlo,
  validateProject,
  type Project,
} from "@novaripple/engine";

function usage(): never {
  console.error(`NovaRipple CLI

Usage:
  novaripple validate <project.json>
  novaripple run <project.json> --scenario <id> --runs 200 [--json]
  novaripple recommend <project.json> --scenario <id> --runs 200 [--json]
  novaripple template <bicycle|seasonal|single> --out <project.json>
`);
  process.exit(1);
}

function arg(flag: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index >= 0) return process.argv[index + 1];
  return fallback;
}

function loadProject(path: string): Project {
  const text = readFileSync(path, "utf8");
  const parsed: unknown = JSON.parse(text);
  return requireProject(parsed);
}

function scenarioOf(project: Project, id: string | undefined) {
  if (!id) return project.scenarios[0] ?? { id: "normal", name: "Normal", disruptions: [], recoveryActions: [] };
  const found = project.scenarios.find((scenario) => scenario.id === id);
  if (!found) throw new Error(`Unknown scenario "${id}"`);
  return found;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (!command) usage();

  if (command === "validate") {
    const path = process.argv[3];
    if (!path) usage();
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    const result = validateProject(parsed);
    if (!result.ok) {
      for (const error of result.errors) console.error(`${error.path}: ${error.message}`);
      process.exit(1);
    }
    for (const warning of result.warnings) console.error(`warning ${warning.path}: ${warning.message}`);
    console.log(JSON.stringify({ ok: true, warnings: result.warnings }, null, 2));
    return;
  }

  if (command === "template") {
    const id = process.argv[3];
    const out = arg("--out");
    if (!id || !out) usage();
    const project = getTemplate(id);
    writeFileSync(out, `${JSON.stringify(project, null, 2)}\n`);
    console.error(`Wrote ${out}`);
    return;
  }

  if (command === "run") {
    const path = process.argv[3];
    if (!path) usage();
    const project = loadProject(path);
    const scenario = scenarioOf(project, arg("--scenario"));
    const runs = Number(arg("--runs", "200"));
    const result = runMonteCarlo(project, scenario, { runs, seed: project.seed });
    const payload = {
      scenarioId: scenario.id,
      seed: project.seed,
      runs,
      aggregate: result.aggregate,
      sampleMetrics: result.sample,
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (command === "recommend") {
    const path = process.argv[3];
    if (!path) usage();
    const project = loadProject(path);
    const scenario = scenarioOf(project, arg("--scenario"));
    const runs = Number(arg("--runs", "200"));
    const result = recommendRecovery(project, scenario, { runs, seed: project.seed });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "compare") {
    const path = process.argv[3];
    if (!path) usage();
    const project = loadProject(path);
    const runs = Number(arg("--runs", "200"));
    const result = compareScenarios(project, project.scenarios.filter((scenario) => scenario.recoveryActions.length > 0), {
      runs,
      seed: project.seed,
      disruptedFrom: project.scenarios[0],
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  usage();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
