#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";
import { checkForUpdate, getLatestVersionFromGithub } from "./updateCheck.js";
import { resolveVersion, isBinaryBuild } from "./version.js";
import { checkForWebappOta } from "./ota/client.js";

// Installed version, read from package.json (single source of truth) in the
// npm package, or injected at build time in the compiled binary (version.ts).
const PKG_VERSION = resolveVersion();

// Fire-and-forget update check: never blocks stdio startup, writes only to
// stderr (never stdout), and no-ops on any failure. En el binario compilado la
// versión "latest" sale de las releases de GitHub (no hay npm en la máquina).
const updateDeps = isBinaryBuild()
  ? {
    getLatestVersion: getLatestVersionFromGithub,
    updateHint:
        "descargá el binario nuevo desde github.com/Fintecia/fintecia-mcp/releases",
  }
  : {};

void checkForUpdate({
  getInstalledVersion: () => PKG_VERSION,
  ...updateDeps,
});

// OTA de la webapp: fire-and-forget, TTL 1/día, best-effort. Nunca bloquea el
// arranque; un fallo deja la seed empaquetada como fallback.
void checkForWebappOta();

serveStdio(() => createServer(), {
  onerror: (error) => console.error("Fintecia MCP server error:", error),
});
