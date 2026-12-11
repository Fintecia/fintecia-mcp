#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer, createRuntime } from "./server.js";
import { checkForUpdate, getLatestVersionFromGithub } from "./updateCheck.js";
import { resolveVersion, isBinaryBuild } from "./version.js";
import { checkForWebappOta } from "./ota/client.js";
import { detectLaunchMode, shouldOpenBrowser, openBrowser } from "./launch.js";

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

// Estado compartido (SessionStore + FileFielStore + Keychain + deps) — creado
// UNA vez para que la webapp (HTTP) y el agente (stdio) vean la misma sesión.
const runtime = createRuntime();

// La webapp se sirve SIEMPRE al arrancar el ejecutable (webapp-first): el
// usuario puede entrar directo a http://127.0.0.1:3210 sin que un agente haya
// pedido nada. Idempotente: si `fintecia_login` lo vuelve a pedir, devuelve el
// mismo handle.
let webappUrl: string | null = null;
try {
  const webapp = await runtime.ensureWebapp();
  webappUrl = webapp.url;
} catch (err) {
  // Un fallo del server HTTP no debe tumbar el modo stdio (el agente sigue
  // pudiendo arrancar el onboarding por fintecia_login y ver el error real).
  console.error("Fintecia: no se pudo iniciar el servidor web local:", (err as Error).message);
}

// Modo stdio MCP en paralelo: el factory se resuelve lazy (solo cuando un
// agente conecta y manda el primer mensaje), así el arranque eager del HTTP no
// construye el McpServer si nadie lo pidió.
serveStdio(() => createServer({}, runtime), {
  onerror: (error) => console.error("Fintecia MCP server error:", error),
});

// Doble clic / terminal → abrir el browser default con la webapp. Nunca cuando
// un host MCP nos lanzó por stdio (ahí stdin es un pipe, no un humano).
if (webappUrl && shouldOpenBrowser(detectLaunchMode())) {
  openBrowser(webappUrl);
}
