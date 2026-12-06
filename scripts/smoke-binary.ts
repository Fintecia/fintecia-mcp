/**
 * Smoke del binario standalone: compila el binario Linux con la versión
 * inyectada en build time, lo arranca con un `initialize` de MCP y verifica que
 * responde `serverInfo.version` igual a la de package.json. Falla si el binario
 * no compila, no arranca o reporta otra versión.
 */
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
};

const tmp = mkdtempSync(join(os.tmpdir(), "fintecia-binary-smoke-"));
const bin = join(tmp, "fintecia-mcp");

try {
  const result = await Bun.build({
    entrypoints: [join(root, "src", "index.ts")],
    compile: { target: "bun-linux-x64", outfile: bin },
    define: { FINTECIA_BUILD_VERSION: JSON.stringify(pkg.version) },
  });
  if (!result.success) {
    console.error("✗ smoke: falló el build del binario");
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }

  const request = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smoke", version: "1.0" },
    },
  });

  // `serveStdio` lee mensajes newline-delimited: sin el `\n` final no procesa el
  // request y el spawn termina por timeout sin respuesta.
  const res = spawnSync(bin, [], { input: `${request}\n`, encoding: "utf8", timeout: 15_000 });
  if (res.error) {
    console.error(`✗ smoke: el binario no arrancó: ${res.error.message}`);
    process.exit(1);
  }
  const line = res.stdout.split("\n").find((l) => l.includes('"serverInfo"'));
  if (!line) {
    console.error(`✗ smoke: no hubo respuesta initialize. stderr: ${res.stderr}`);
    process.exit(1);
  }
  const version = (
    JSON.parse(line) as { result?: { serverInfo?: { version?: string } } }
  ).result?.serverInfo?.version;
  if (version !== pkg.version) {
    console.error(`✗ smoke: el binario reportó v${version}, se esperaba v${pkg.version}`);
    process.exit(1);
  }
  console.log(`✓ binary smoke OK (v${version})`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
