# NovaRipple

Break a supply chain on purpose and see which recovery plan actually works across hundreds of simulated futures.

Live demo: [https://milad32730.github.io/novaripple/](https://milad32730.github.io/novaripple/)

![NovaRipple workspace showing the animated bicycle network](docs/images/hero.gif)

Social preview: [docs/images/social-preview.png](docs/images/social-preview.png).

NovaRipple is an open-source, local-first supply chain simulator. Planners disrupt an animated network, run Monte Carlo simulations, and compare recovery plans. People use the web app. Agents use the same deterministic engine through a CLI and a local MCP server.

It is not an ERP, warehouse management system, or live digital twin. Results are estimates under the user's assumptions.

## Why this exists

Spreadsheet disruption reviews rarely show how a shortage moves across several tiers. Enterprise simulators need specialist setup. Language models can suggest recovery actions, but they should not be trusted to calculate the consequences. NovaRipple keeps the calculation in a tested engine and keeps the data on the user's machine.

## Quick start

Requires Node.js 22 or newer.

```bash
npm ci
npm test
npm run build
npm run dev
```

The development server prints a local URL. The production build is served under `/novaripple/` by default.

Open the bicycle template, click **Close the main supplier**, play the timeline, then generate and compare recovery plans. No account, installation beyond the repo, or API key is required for the web demo.

## Import

- Native JSON round-trips a complete project.
- CSV templates cover SKUs, nodes, lanes, supplier offers, inventory, demand, and initial shipments.
- XLSX workbooks use one worksheet per table. Values are read; formulas and macros are not executed.
- Inventory Intelligence v3 JSON backups can be imported one way. See [docs/import.md](docs/import.md).

All bundled demonstration data is synthetic.

## CLI

```bash
npm run build
node packages/cli/dist/cli.js validate project.json
node packages/cli/dist/cli.js run project.json --scenario close-main-supplier --runs 200 --json
node packages/cli/dist/cli.js recommend project.json --scenario close-main-supplier --runs 200 --json
node packages/cli/dist/cli.js template bicycle --out project.json
```

JSON results go to stdout. Diagnostics go to stderr. Invalid input returns a nonzero exit code.

## MCP

```bash
node packages/mcp/dist/server.js
```

See [docs/mcp.md](docs/mcp.md) and [skills/novaripple/SKILL.md](skills/novaripple/SKILL.md).

## Architecture

See [docs/architecture.md](docs/architecture.md) and [docs/model.md](docs/model.md).

## Model limitations

- The network must be a directed acyclic graph.
- Unmet demand is lost sales; v1 does not backorder.
- Disruptions affect new dispatches only.
- Candidate recovery plans are bounded heuristics, not guaranteed optima.
- One currency per project; no conversion.

## Roadmap

- Optional bring-your-own language model that proposes a scenario for the user to review
- Compressed share links
- Richer editing and additional templates

## Privacy

User data stays local by default. There is no telemetry. The static app loads no runtime CDN assets and requires no remote fonts. Optional future AI features, if added, will remain off unless the user configures them.

## License

Apache License 2.0. Copyright 2026 Milad Ahmadi (MiladNova).

The NovaRipple and MiladNova names and the MiladNova logo are trademarks of Milad Ahmadi. This notice does not restrict the rights granted by the Apache License. See [NOTICE](NOTICE).
