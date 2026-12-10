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
import { failFastMissingSeed } from "./build-binary-lib.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
};
// Versión de la webapp (seed), inyectada para que el cliente OTA la compare.
const webappPkg = JSON.parse(
  readFileSync(join(root, "webapp", "package.json"), "utf8"),
) as { version: string };

// Seed empaquetada (Fase 1 del asset OTA): si el build web de la webapp existe
// en `webapp/dist/`, se embebe en el binario. Si no, el binario sirve el login
// HTML de fallback. En release (`FINTECIA_REQUIRE_SEED=1`) falla fast si la
// seed falta, para no publicar un binario sin webapp embebida.
const webappDist = join(root, "webapp", "dist");
const seedIndex = join(webappDist, "index.html");
const seedExists = existsSync(seedIndex);
const assets = seedExists ? [webappDist] : [];
if (failFastMissingSeed(process.env.FINTECIA_REQUIRE_SEED, seedExists)) {
  console.error(
    "✗ FINTECIA_REQUIRE_SEED=1 pero webapp/dist/index.html no existe — " +
      "builda la webapp antes (npm run build:webapp).",
  );
  process.exit(1);
}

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
      FINTECIA_WEBAPP_VERSION: JSON.stringify(webappPkg.version),
    },
  });
  if (!result.success) {
    console.error(`✗ build falló para ${target}`);
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  console.log(`✓ ${outfile} (v${pkg.version})${assets.length ? " + webapp seed" : ""}`);
}
