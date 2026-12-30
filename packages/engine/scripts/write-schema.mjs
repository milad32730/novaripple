import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { projectJsonSchema } from "../dist/schema.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "schema");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "project.schema.json"), `${JSON.stringify(projectJsonSchema(), null, 2)}\n`);
