# Architecture

NovaRipple is an npm workspaces monorepo.

```text
packages/engine     schema, validation, simulation, recommendations
packages/importer   CSV, workbook, JSON, Inventory Intelligence mapping
packages/cli        command-line interface
packages/mcp        local stdio MCP server
apps/web            React app and simulation worker
```

All interfaces call the same engine. Given identical inputs and seed, the web app, CLI, and MCP server return identical results.

The engine has no DOM or Node-only APIs. The web app runs Monte Carlo work in a Web Worker, keeps a full trace only for the displayed run, and aggregates other runs from daily summaries.

Persistence is local IndexedDB, with an in-memory fallback and a warning if IndexedDB is unavailable.

The static site is built with Vite and a configurable base path. GitHub Pages uses `/novaripple/`.
