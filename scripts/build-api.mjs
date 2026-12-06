import { build } from "esbuild";
import { copyFile, mkdir, writeFile } from "node:fs/promises";

await mkdir("api-dist", { recursive: true });
await build({
  entryPoints: ["api/src/index.ts"],
  outfile: "api-dist/index.cjs",
  platform: "node",
  target: "node22",
  format: "cjs",
  bundle: true,
  external: ["@azure/functions"],
});
await copyFile("api/host.json", "api-dist/host.json");
await writeFile("api-dist/package.json", JSON.stringify({
  name: "catalog-cms-api",
  version: "0.1.0",
  private: true,
  main: "index.cjs",
  dependencies: { "@azure/functions": "^4.17.1" },
}, null, 2) + "\n");
