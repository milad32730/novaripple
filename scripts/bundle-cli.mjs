import { build } from "esbuild";
import { chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [join(root, "packages/cli/src/cli.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: join(root, "packages/cli/dist/cli.js"),
  banner: { js: "#!/usr/bin/env node" },
});
chmodSync(join(root, "packages/cli/dist/cli.js"), 0o755);
