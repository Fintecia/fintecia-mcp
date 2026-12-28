import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import os from "node:os";

/**
 * Anonymous install ID — a stable UUID persisted in ~/.fintecia/install-id.
 * Used to attribute telemetry + measure MCP→signup conversion (the ID is
 * later matched to the account at registration). No PII.
 */

let cached: string | null = null;
/** True cuando ESTE proceso creó el install-id (primer run en esta máquina). */
let wasCreated = false;

/**
 * `homeDir` es inyectable para tests (Bun cachea `os.homedir()` e ignora
 * `$HOME`); en producción cae al home real.
 */
export function getInstallId(homeDir: string = os.homedir()): string {
  if (cached) return cached;

  const file = path.join(homeDir, ".fintecia", "install-id");
  try {
    const existing = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f-]{36}$/.test(existing)) {
      cached = existing;
      return existing;
    }
  } catch {
    // no file yet → generate
  }

  const id = randomUUID();
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, id, { mode: 0o600 });
  } catch {
    // best-effort persistence; a fresh ID next run is acceptable
  }
  cached = id;
  wasCreated = true;
  return id;
}

/**
 * ¿Este proceso acaba de crear el install-id? Es el "primer run" del MCP en
 * esta máquina (señal de la etapa 3 del funnel → `mcp_installed`). Resuelve el
 * ID si aún no fue resuelto (idempotente; `getInstallId` ya se llama al
 * construir la telemetría, así que acá es gratis).
 */
export function isFirstInstall(homeDir?: string): boolean {
  getInstallId(homeDir);
  return wasCreated;
}
