/**
 * Compila el servidor MCP a binarios standalone (Linux + Windows x64), sin
 * Node ni Bun en la máquina del usuario (issue #50). La versión se inyecta en
 * build time desde package.json (fuente única) vía `define`, porque dentro del
 * binario no hay un package.json en disco que leer.
 *
 * Uso: bun scripts/build-binary.ts
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
};

// Seed empaquetada (Fase 1 del asset OTA): si hay un build web de la webapp
// copiado en `webapp-dist/`, se embebe en el binario. Si no, el binario sirve
// el login HTML de fallback.
const webappDist = join(root, "webapp-dist");
const assets = existsSync(join(webappDist, "index.html")) ? [webappDist] : [];

const targets: { target: "bun-linux-x64" | "bun-windows-x64"; outfile: string }[] = [
  { target: "bun-linux-x64", outfile: join(root, "dist", "fintecia-mcp-linux-x64") },
  { target: "bun-windows-x64", outfile: join(root, "dist", "fintecia-mcp-windows-x64.exe") },
];

for (const { target, outfile } of targets) {
  const result = await Bun.build({
    entrypoints: [join(root, "src", "index.ts")],
    compile: {
      target,
      outfile,
      ...(assets.length ? { assets } : {}),
    },
    define: {
      FINTECIA_BUILD_VERSION: JSON.stringify(pkg.version),
    },
  });
  if (!result.success) {
    console.error(`✗ build falló para ${target}`);
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  console.log(`✓ ${outfile} (v${pkg.version})${assets.length ? " + webapp seed" : ""}`);
}
