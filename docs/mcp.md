# MCP server

The NovaRipple MCP server uses local stdio. It only simulates. It never places orders or changes external systems.

```bash
npm run build
node packages/mcp/dist/server.js
```

## Tools

- `list_templates`
- `get_template`
- `validate_project`
- `run_simulation`
- `compare_scenarios`
- `recommend_recovery`

Every input is validated with the shared schema and the same limits as the engine. By default, tools accept project data rather than filesystem paths.

Daily traces are omitted unless requested, and returned traces are capped.

## Cursor

```json
{
  "mcpServers": {
    "novaripple": {
      "command": "node",
      "args": ["packages/mcp/dist/server.js"]
    }
  }
}
```

## Claude Code

```bash
claude mcp add novaripple -- node /absolute/path/to/packages/mcp/dist/server.js
```

## Other clients

Point the client at `node packages/mcp/dist/server.js` with stdio transport. Log output goes to stderr so stdout remains the protocol channel.
