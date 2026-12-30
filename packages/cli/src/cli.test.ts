import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { bicycleTemplate, runMonteCarlo } from "@novaripple/engine";

const cli = join(import.meta.dirname, "cli.ts");

function run(args: string[]) {
  return spawnSync("npx", ["tsx", cli, ...args], { encoding: "utf8" });
}

describe("CLI", () => {
  it("writes a template and matches engine results", () => {
    const dir = mkdtempSync(join(tmpdir(), "novaripple-"));
    const file = join(dir, "project.json");
    const created = run(["template", "bicycle", "--out", file]);
    expect(created.status).toBe(0);
    const project = JSON.parse(readFileSync(file, "utf8"));
    const validated = run(["validate", file]);
    expect(validated.status).toBe(0);

    const cliRun = run(["run", file, "--scenario", "close-main-supplier", "--runs", "6", "--json"]);
    expect(cliRun.status).toBe(0);
    const payload = JSON.parse(cliRun.stdout);
    const engine = runMonteCarlo(bicycleTemplate(), bicycleTemplate().scenarios[0]!, { runs: 6, seed: project.seed });
    expect(payload.aggregate.meanFillRate).toBeCloseTo(engine.aggregate.meanFillRate, 10);
    expect(payload.aggregate.meanTotalCost).toBeCloseTo(engine.aggregate.meanTotalCost, 8);
  });

  it("returns a nonzero exit code for invalid input", () => {
    const dir = mkdtempSync(join(tmpdir(), "novaripple-"));
    const file = join(dir, "bad.json");
    writeFileSync(file, JSON.stringify({ schemaVersion: 1 }));
    const result = run(["validate", file]);
    expect(result.status).not.toBe(0);
    expect(result.stderr.length).toBeGreaterThan(0);
  });
});
