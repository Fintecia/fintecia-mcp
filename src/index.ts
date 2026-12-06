#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";
import { checkForUpdate } from "./updateCheck.js";
import { resolveVersion } from "./version.js";

// Installed version, read from package.json (single source of truth) in the
// npm package, or injected at build time in the compiled binary (version.ts).
const PKG_VERSION = resolveVersion();

// Fire-and-forget update check: never blocks stdio startup, writes only to
// stderr (never stdout), and no-ops on any failure.
void checkForUpdate({ getInstalledVersion: () => PKG_VERSION });

serveStdio(() => createServer(), {
  onerror: (error) => console.error("Fintecia MCP server error:", error),
});
