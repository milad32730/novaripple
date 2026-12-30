# CLI

After `npm run build`:

```bash
node packages/cli/dist/cli.js validate project.json
node packages/cli/dist/cli.js run project.json --scenario close-main-supplier --runs 200 --json
node packages/cli/dist/cli.js recommend project.json --scenario close-main-supplier --runs 200 --json
node packages/cli/dist/cli.js template bicycle --out project.json
```

The CLI uses the same engine, seed handling, and limits as the web app and MCP server.
