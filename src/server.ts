import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Server } from "node:http";
import { TOOLS } from "./tools.js";
import { createHandlers, createAutoDownloadController, triggerDownloadForRfc, type HandlerDeps, type ToolHandler, type AutoDownloadController } from "./handlers.js";
import { FINANCIALS_GLOSSARY } from "./glossary.js";
import { TelemetryClient, type TelemetryClientConfig } from "./telemetry/client.js";
import { SessionStore } from "./auth/session.js";
import { FileFielStore } from "./fiel/store.js";
import { startOnboardServer } from "./onboard/server.js";
import { detectKeychain, fielKeychainKey, type Keychain } from "./keychain/keychain.js";
import { KeychainFielProvider } from "./sat/keychainFielProvider.js";
import { KeychainCifradoKey } from "./sat/cifradoKey.js";
import { cifradoBinarioLazy, type CifradoBinario } from "./sat/cifrado.js";
import { API_BASE_URL, FIREBASE_WEB_CONFIG } from "./auth/firebaseConfig.js";
import { resolveVersion } from "./version.js";

// Versión del servidor: leída de package.json (fuente única) en el paquete
// npm; inyectada en build time en el binario compilado (ver src/version.ts).
const PKG_VERSION = resolveVersion();

/**
 * Overridable dependencies for `createServer`. Used by tests (and the smoke
 * seam) to inject the telemetry transport; production passes nothing. `agent`
 * is never injectable — it is always derived from the `initialize` handshake.
 */
export interface CreateServerOptions {
  telemetry?: Omit<TelemetryClientConfig, "agent">;
}

/**
 * Estado compartido entre el server HTTP (webapp, 127.0.0.1) y el server MCP
 * (stdio). Se crea UNA vez por proceso: la webapp escribe la sesión (`/auth`)
 * y las credenciales (`/fiel`), y las tools MCP leen exactamente esas mismas
 * instancias (`SessionStore` + `FileFielStore` + `Keychain`). Si cada server
 * armara las suyas, el login de la webapp no sería visible para el agente.
 */
export interface Runtime {
  session: SessionStore;
  fielStore: FileFielStore;
  keychain: Keychain;
  fielProvider: KeychainFielProvider;
  cifradoBinario: CifradoBinario;
  telemetry: TelemetryClient;
  deps: HandlerDeps;
  handlers: Map<string, ToolHandler>;
  /** Controlador de la auto-descarga (start/stop runtime-updatable). */
  autoDownload: AutoDownloadController;
  /** Idempotente: arranca el server HTTP una vez y devuelve su handle+URL. */
  ensureWebapp: () => Promise<{ server: Server; url: string }>;
}

/**
 * Crea el runtime compartido (deps + handlers + telemetry) y el arrancador
 * idempotente del server HTTP. No crea el McpServer: ese es el trabajo de
 * `createServer`, que consume este runtime.
 */
export function createRuntime(options: CreateServerOptions = {}): Runtime {
  const session = new SessionStore();
  const fielStore = new FileFielStore();
  const keychain = detectKeychain(process.platform);
  const fielProvider = new KeychainFielProvider(fielStore, keychain);
  // Cifrado en reposo (issue #230): clave lazy en el keychain del SO.
  const cifradoBinario = cifradoBinarioLazy(() =>
    new KeychainCifradoKey(keychain).getKey(),
  );

  // Telemetry opt-out (product decision, flujo-adquisicion.md §3c): default ON.
  const telemetryEnabled =
    process.env.FINTECIA_TELEMETRY !== "off" && process.env.FINTECIA_TELEMETRY !== "0";

  const telemetry = new TelemetryClient({
    baseUrl: API_BASE_URL,
    enabled: telemetryEnabled,
    ...options.telemetry,
  });

  const deps: HandlerDeps = {
    fielProvider,
    fielStore,
    uploadBaseUrl: API_BASE_URL,
    getAuthToken: async () => session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
    emit: (event, data) => telemetry.emit(event, data),
    cifradoBinario,
    listEfirmas: async () => {
      const rfcs = await fielStore.list();
      return Promise.all(
        rfcs.map(async (rfc) => ({
          rfc,
          hasPassword: (await keychain.get(fielKeychainKey(rfc))) !== null,
        })),
      );
    },
  };
  // Auto-descarga local opt-in (mcp #21): controlador mutable para arrancar/
  // detener el loop cuando la config cambie (UI o tool). Off por defecto.
  const autoDownload = createAutoDownloadController(deps);
  deps.autoDownload = autoDownload;

  const handlers = createHandlers(deps);

  // Server HTTP idempotente: la primera llamada arranca (doble clic eager o
  // fintecia_login lazy); las siguientes devuelven el mismo handle.
  let webappPromise: Promise<{ server: Server; url: string }> | null = null;
  const ensureWebapp = (): Promise<{ server: Server; url: string }> => {
    webappPromise ??= startOnboardServer(
      fielStore,
      session,
      undefined,
      keychain,
      () => telemetry.emit("fiel_configured"),
      cifradoBinario,
      (rfc) => triggerDownloadForRfc(deps, rfc),
      autoDownload,
      undefined,
      undefined,
      undefined,
      (event, data) => telemetry.emit(event, data),
    );
    return webappPromise;
  };

  return {
    session,
    fielStore,
    keychain,
    fielProvider,
    cifradoBinario,
    telemetry,
    deps,
    handlers,
    autoDownload,
    ensureWebapp,
  };
}

/**
 * Fintecia MCP server — local, read-only (+ local e-firma download).
 *
 * Auth is loopback OAuth: the webapp signs in with Google via the Firebase Web
 * SDK and POSTs the tokens to the loopback server, which stores them in the
 * SHARED in-process `SessionStore`. The upload handler reads the ID token from
 * that same store.
 *
 * `runtime` (creado por `createRuntime`) trae el estado compartido; por defecto
 * se crea uno nuevo (back-compat para tests/smoke).
 */
export function createServer(options: CreateServerOptions = {}, runtime: Runtime = createRuntime(options)): McpServer {
  const server = new McpServer({ name: "fintecia-mcp", version: PKG_VERSION });

  // El agente (host MCP) se resuelve del handshake `initialize`; acá se reusa
  // la instancia de telemetry del runtime compartido, pero el resolver se arma
  // contra ESTE McpServer. Como el resolver es lazy (emit time), el server HTTP
  // que arranca antes sigue emitiendo con agent="unknown" hasta que un agente
  // conecta — correcto.
  runtime.telemetry.setAgentResolver(() => server.server.getClientVersion()?.name);

  const withTelemetry = (name: string, handler: ToolHandler): ToolHandler => {
    return async (input) => {
      const start = Date.now();
      try {
        const result = await handler(input);
        runtime.telemetry.emit("tool_called", {
          tool: name,
          outcome: "success",
          durationMs: Date.now() - start,
        });
        return result;
      } catch (err) {
        runtime.telemetry.emit("tool_called", {
          tool: name,
          outcome: "error",
          durationMs: Date.now() - start,
        });
        throw err;
      }
    };
  };

  for (const tool of TOOLS) {
    const handler = runtime.handlers.get(tool.name);
    if (!handler) continue;

    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      withTelemetry(tool.name, (input) => handler(input as Record<string, unknown>)),
    );
  }

  // Auth trigger (loopback). No es un tool de dominio: devuelve la URL del
  // server HTTP (que ya puede estar arrancado eager desde el binario, o se
  // arranca acá lazy si un agente lo pide primero).
  server.registerTool(
    "fintecia_login",
    {
      description:
        "Return the local webapp URL (loopback OAuth) so the user can sign " +
        "in with Google and load their e-firma. Call this FIRST — the session " +
        "is required by every authenticated tool. After the user finishes, call " +
        "fintecia_efirmas to discover the registered e-firmas.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      runtime.telemetry.emit("login_started");
      const { url } = await runtime.ensureWebapp();
      return {
        content: [
          {
            type: "text",
            text:
              `Abre esta URL en tu navegador para iniciar sesión con Google ` +
              `y conectar tu e-firma:\n\n${url}`,
          },
        ],
      };
    },
  );

  // Static field glossary — no auth, no backend round-trip.
  server.registerTool(
    "fintecia_glosario",
    {
      description:
        "Field dictionary for the fintecia_* tools: what every field means " +
        "(money objects, NIF B-3/B-6, taxes vs prepaid ISR, IVA in the balance). " +
        "Static and auth-free — call it once to interpret fintecia_financials.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({ glosario: FINANCIALS_GLOSSARY }, null, 2),
        },
      ],
    }),
  );

  return server;
}
