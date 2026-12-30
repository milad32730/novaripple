import type { CandidatePlan, ComparisonResult, Project, Scenario } from "@novaripple/engine";
import { escapeHtml, money, pct } from "./format";

export function buildDecisionReport(
  project: Project,
  scenario: Scenario,
  comparison: ComparisonResult,
  selectedPlan: CandidatePlan | null,
): string {
  const rows = comparison.scenarios
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.scenarioName)}</td>
        <td>${pct(row.aggregate.meanFillRate)}</td>
        <td>${pct(row.aggregate.p10FillRate)}</td>
        <td>${escapeHtml(money(row.aggregate.meanProfit, project.currency))}</td>
        <td>${escapeHtml(money(row.aggregate.meanLostRevenue, project.currency))}</td>
        <td>${pct(row.aggregate.stockoutProbability)}</td>
      </tr>`,
    )
    .join("");
  const actions = (selectedPlan?.actions ?? scenario.recoveryActions)
    .map((action) => `<li>${escapeHtml(action.type)} · ${escapeHtml(action.id)}</li>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NovaRipple decision report</title>
  <style>
    body { font-family: Georgia, serif; margin: 32px; color: #14203f; }
    table { border-collapse: collapse; width: 100%; }
    td, th { border-bottom: 1px solid #ccd; padding: 8px; text-align: left; }
  </style>
</head>
<body>
  <h1>NovaRipple decision report</h1>
  <p>${escapeHtml(project.name)} · ${escapeHtml(project.currency)} · seed ${project.seed} · ${comparison.runs} runs · ${project.horizonDays} days</p>
  <p>Scenario: ${escapeHtml(scenario.name)}</p>
  <h2>Assumptions</h2>
  <ul>
    <li>Directed acyclic network with lost sales and no backorders.</li>
    <li>Disruptions affect new dispatches only. Shipments already in transit keep their scheduled arrival.</li>
    <li>All bundled demonstration data is synthetic.</li>
    <li>Outputs are simulations under the project assumptions, not operational forecasts.</li>
  </ul>
  <h2>Results</h2>
  <table>
    <thead><tr><th>Scenario</th><th>Mean fill rate</th><th>Worse-service fill rate</th><th>Mean profit</th><th>Lost sales</th><th>Stockout probability</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <h2>Selected plan</h2>
  <p>${escapeHtml(selectedPlan?.name ?? "No candidate plan selected")}</p>
  <ul>${actions || "<li>No recovery actions</li>"}</ul>
  <p><strong>Disclaimer:</strong> These figures are simulation estimates. They are not purchase orders, forecasts of record, or guarantees.</p>
</body>
</html>`;
}
