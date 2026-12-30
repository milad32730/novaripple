import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { bicycleTemplate, runMonteCarlo } from "@novaripple/engine";

describe("MCP server", () => {
  it("lists tools and runs a simulation", async () => {
    const serverPath = join(import.meta.dirname, "server.ts");
    const transport = new StdioClientTransport({
      command: "npx",
      args: ["tsx", serverPath],
    });
    const client = new Client({ name: "novaripple-test", version: "1.0.0" });
    await client.connect(transport);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((tool) => tool.name).sort();
      expect(names).toEqual(
        [
          "compare_scenarios",
          "get_template",
          "list_templates",
          "recommend_recovery",
          "run_simulation",
          "validate_project",
        ].sort(),
      );

      const project = bicycleTemplate();
      const result = await client.callTool({
        name: "run_simulation",
        arguments: { project, scenarioId: "close-main-supplier", runs: 5 },
      });
      const block = result.content.find((item) => item.type === "text");
      expect(block && "text" in block).toBe(true);
      const payload = JSON.parse(block && "text" in block ? block.text : "{}");
      const engine = runMonteCarlo(project, project.scenarios[0]!, { runs: 5, seed: project.seed });
      expect(payload.aggregate.meanFillRate).toBeCloseTo(engine.aggregate.meanFillRate, 10);
    } finally {
      await client.close();
    }
  });
});
