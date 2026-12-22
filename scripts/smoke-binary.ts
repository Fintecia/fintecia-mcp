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
import { spawn } from "node:child_process";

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

  const version = await runSmoke(bin, request).catch((err: Error) => {
    console.error(`✗ smoke: ${err.message}`);
    process.exit(1);
  });
  if (version !== pkg.version) {
    console.error(`✗ smoke: el binario reportó v${version}, se esperaba v${pkg.version}`);
    process.exit(1);
  }
  console.log(`✓ binary smoke OK (v${version})`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

/**
 * Arranca el binario, le manda un `initialize` por stdin y devuelve la versión
 * que reporta en `serverInfo`. El binario es un servidor long-running (HTTP de
 * la webapp + stdio MCP), así que NUNCA termina solo: en cuanto llega la
 * respuesta lo matamos con SIGKILL. El timeout de 15s es solo el fallback de
 * "no respondió nada".
 */
async function runSmoke(bin: string, request: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    // Puerto efímero de la webapp: el smoke no debe chocar con un MCP ya
    // corriendo en 3210.
    const child = spawn(bin, [], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, FINTECIA_WEBAPP_PORT: "0" },
    });
    let settled = false;
    const settle = (fn: () => void) => {
      if (!settled) {
        settled = true;
        fn();
      }
    };

    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d.toString()));

    const killer = setTimeout(() => {
      child.kill("SIGKILL");
      settle(() => reject(new Error(`no hubo respuesta initialize. stderr: ${stderr}`)));
    }, 15_000);

    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d.toString();
      const line = buf.split("\n").find((l) => l.includes('"serverInfo"'));
      if (!line) return;
      clearTimeout(killer);
      try {
        const version = (
          JSON.parse(line) as { result?: { serverInfo?: { version?: string } } }
        ).result?.serverInfo?.version;
        settle(() => resolve(version));
      } catch (err) {
        settle(() => reject(new Error(`respuesta initialize inválida: ${(err as Error).message}`)));
      }
      // En cuanto tenemos la respuesta ya no necesitamos el proceso vivo.
      child.kill("SIGKILL");
    });

    child.on("error", (err) => {
      clearTimeout(killer);
      settle(() => reject(new Error(`el binario no arrancó: ${err.message}`)));
    });

    child.on("close", () => {
      settle(() => reject(new Error(`el binario terminó sin responder initialize. stderr: ${stderr}`)));
    });

    // `serveStdio` lee mensajes newline-delimited: sin el `\n` final no procesa
    // el request.
    child.stdin.write(`${request}\n`);
    child.stdin.end();
  });
}
