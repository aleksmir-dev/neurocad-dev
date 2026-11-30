// Generates `types.ts` in every module from the backend OpenAPI schema
// (openapi-typescript) and adds one module-friendly alias per schema:
//   components["schemas"]["HealthResponse"] -> export type HealthResponse = ...
// so module code can `import type { HealthResponse } from "./types"`.
//
// The backend must be running (default: http://127.0.0.1:8000).
// Each module's API prefix == its directory name, so the schema is sliced
// by the first path segment: /health/... -> src/core/health/types.ts
// (the `components` section is shared and kept intact).
//
// Usage: npm run gen:types   (from front/)  or  API_URL=... npm run gen:types
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString } from "openapi-typescript";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";
const here = dirname(fileURLToPath(import.meta.url));
const CORE = resolve(here, "..", "src", "core");

const response = await fetch(`${API_URL}/openapi.json`);
if (!response.ok) {
  throw new Error(`GET ${API_URL}/openapi.json -> ${response.status}`);
}
const schema = await response.json();

const prefixOf = (path) => path.split("/").filter(Boolean)[0];

const modules = new Set(
  Object.keys(schema.paths ?? {})
    .map(prefixOf)
    .filter(Boolean),
);

const schemaNames = Object.keys(schema.components?.schemas ?? {});

for (const module of modules) {
  const sliced = {
    ...schema,
    paths: Object.fromEntries(
      Object.entries(schema.paths).filter(([path]) => prefixOf(path) === module),
    ),
  };

  const source = astToString(await openapiTS(sliced));
  const aliases = schemaNames
    .map((name) => `export type ${name} = components["schemas"]["${name}"];`)
    .join("\n");

  const header = "// Generated from the backend OpenAPI by `npm run gen:types`. Do not edit.\n\n";
  const dir = resolve(CORE, module);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "types.ts"), `${header}${source}\n${aliases}\n`, "utf8");
  console.log(`types.ts <- /${module}/*  (${schemaNames.length} schema aliases)`);
}
