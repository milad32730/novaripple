# Contributing

Thank you for considering a contribution to NovaRipple.

## Developer Certificate of Origin

By contributing, you certify the [Developer Certificate of Origin](https://developercertificate.org/). Sign off each commit:

```text
Signed-off-by: Your Name <your.email@example.com>
```

Use `git commit -s`.

## Development

```bash
npm ci
npm test
npm run typecheck
npm run lint
npm run build
npm run test:e2e
```

Keep the engine free of DOM and Node-only APIs. Web, CLI, and MCP changes that affect results must preserve identical outputs for the same inputs and seed.

Do not add telemetry, remote fonts, or runtime CDN dependencies.
