# NovaRipple agent skill

Use this skill when you need to inspect a supply network, propose a disruption, run a simulation, or explain recovery options with NovaRipple.

NovaRipple is a local supply chain **simulator**. It is not an ERP, warehouse system, or live digital twin. Results are estimates under the user's assumptions.

## Rules

1. Use the NovaRipple MCP tools or CLI. Do not invent fill rates, costs, or stockout days.
2. Distinguish **assumptions** (network data, disruptions, seed, run count) from **results** (numbers returned by the engine).
3. Never claim a candidate plan is optimal. Call them candidate plans.
4. The MCP server only simulates. It never places orders or changes external systems.
5. Prefer passing project JSON as tool input. Do not ask the server to read arbitrary filesystem paths.
6. Keep traces off unless a day-by-day explanation is required.

## Workflow

1. `list_templates` or `validate_project` to understand the network.
2. Identify suppliers, warehouses, customers, lanes, and the scenario under discussion.
3. Propose disruptions using only the supported types: supplier outage, lane closure, lead-time increase, demand change, cost increase.
4. `run_simulation` or `compare_scenarios` with an explicit seed and run count.
5. If recovery is requested, `recommend_recovery`, then explain ranking using returned fill rate and profit.
6. Quote only returned numbers. If a tool returns an error, report the error; do not guess a substitute metric.

## How to explain results

- Fill rate is fulfilled units divided by demand. If no demand occurred, fill rate is 100%.
- Profit is sales revenue minus cost of goods sold, transport, expediting, activation, and holding cost. Ending and in-transit inventory is credited, so buying stock is not treated as a pure loss.
- Economic cost adds lost-sales revenue to those operating costs, so a disruption that stops buying stock is not treated as a saving.
- Operating total cost still includes lost margin, matching the original cost breakdown.
- P10 fill rate is the worse-service tail. P10 profit is the unlucky tenth of simulated futures.
- Compare recovery plans with both the normal and disrupted references.
- State the seed, run count, and that outputs are simulations.

## CLI equivalents

```bash
novaripple validate project.json
novaripple run project.json --scenario close-main-supplier --runs 200 --json
novaripple recommend project.json --scenario close-main-supplier --runs 200 --json
novaripple template bicycle --out project.json
```
