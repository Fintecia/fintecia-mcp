import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createServer,
  type Server,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { inspectFiel, inspectCsd, extractRazonSocial, extractValidTo } from "../fiel/fiel.js";
import { decodeFileForFiel } from "../fiel/decode.js";
import { bundledWebappDist } from "../webappDist.js";
import { resolveWebappDist } from "../ota/resolveDist.js";
import { tryServeStatic } from "./static.js";
import { isLoopbackOrigin } from "./guard.js";
import { RateLimiter } from "./ratelimit.js";
import {
  CfdiIndexStore,
  defaultDownloadsDir,
  defaultIndexFile,
} from "../fin/cfdiIndex.js";
import { readCfdiXml, searchEntries } from "../fin/readLocal.js";
import { parseCfdiXml } from "../sat/cfdi/parser.js";
import { derivarCandidatos } from "../fin/clientCandidates.js";
import { readAutoDownloadSettings } from "../config.js";
import { autoDownloadAction } from "../sat/autoDownloadAction.js";
import { emitDueInvoices, type AutoDownloadController, type TelemetryEmitter } from "../handlers.js";
import { buildNotifications } from "./notifications.js";
import type { CifradoBinario } from "../sat/cifrado.js";
import type { FacturarInput } from "../sat/emision/facturar.js";
import { emitirFactura } from "../sat/emision/emitirFactura.js";
import { resolverRazonSocial } from "../sat/emision/emisorProfile.js";
import { makeStampViaBackend } from "../sat/emision/stamp-client.js";
import { FileEmitidosStore } from "../sat/emision/emitidos-store.js";
import { FileRecurringStore, type RecurringStore } from "../fin/recurringStore.js";
import { recurringAction, RecurringNotFoundError, type RecurringActionInput } from "../fin/recurringAction.js";
import { FileIgnoredCandidatesStore, type IgnoredCandidatesStore } from "../fin/ignoredCandidates.js";
import { driftExceeds } from "../fin/autoEmit.js";
import { FileFolioStore } from "../fin/folioStore.js";
import { resolveVersion } from "../version.js";
import { getLatestVersionFromGithub } from "../updateCheck.js";
import { FileIdempotencyStore } from "../sat/emision/idempotency.js";
import { registrarPago, SobrepagoError } from "../sat/emision/pagar.js";
import {
  findFacturaPpd,
  makeLoadFacturaPpd,
  makePagosPrevios,
  listFacturasPpd,
  validarPagoRequest,
} from "../sat/emision/pagarPorts.js";
import { KeychainFielProvider } from "../sat/keychainFielProvider.js";
import { signNonce } from "../sat/efirma-sign.js";
import { premiumUnlock } from "./premium.js";
import { premiumUnlockRoute, remindersRoute, recurringActionRoute, csdSolicitudRoute } from "./routes.js";
import { solicitudCsd } from "../sat/csd-solicitud/solicitud.js";
import { derToPem } from "../sat/csd-solicitud/pem.js";
import type { FielStore, CredencialTipo } from "../fiel/store.js";
import { FIREBASE_WEB_CONFIG, isLocal, AUTH_EMULATOR_URL, API_BASE_URL } from "../auth/firebaseConfig.js";
import { SessionStore, type AuthSession } from "../auth/session.js";
import { type Keychain, detectKeychain, fielKeychainKey } from "../keychain/keychain.js";
import { saveFielPassword } from "../sat/keychainFielProvider.js";
import { getInstallId } from "../telemetry/installId.js";
import { getInstallRef } from "../telemetry/installRef.js";
import { linkIdentityPayload } from "../telemetry/identity.js";

/**
 * Resuelve la razón social EXACTA del emisor desde el perfil fiscal (backend
 * `/api/v1/mcp/profile`). Best-effort: cualquier fallo devuelve `null` y la
 * emisión cae al CN del CSD — la razón social del perfil no debe bloquearla.
 */
async function fetchRazonSocialEmisor(
  rfc: string,
  getFreshIdToken: () => Promise<string | null>,
): Promise<string | null> {
  return resolverRazonSocial(async () => {
    const idToken = await getFreshIdToken();
    if (!idToken) throw new Error("no idToken");
    const res = await fetch(`${API_BASE_URL}/api/v1/mcp/profile`, {
      method: "POST",
      headers: { authorization: `Bearer ${idToken}` },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`profile: ${res.status}`);
    return await res.json();
  }, rfc);
}

/**
 * Onboarding web-local server (127.0.0.1 only). Two responsibilities:
 *   1. Load the e-firma (.cer + .key + password) -> validate + store locally.
 *   2. Loopback OAuth: the page signs in with Google (+ MFA) via the Firebase
 *      Web SDK and POSTs the tokens back to this server, which stores them in
 *      the SessionStore. The password / tokens never leave the process.
 */

/**
 * Paginación de los listados HTML del onboarding (server-rendered, #259).
 * Lógica pura y testeable: el tamaño de página y el cálculo de "Mostrar más"
 * viven acá para que la UI (que inyecta `LIST_PAGE_SIZE` en el script del
 * navegador) y los tests compartan la misma fuente de verdad.
 */
export const LIST_PAGE_SIZE = 5;

/** Cantidad de items visibles tras revelar una página más, sin pasarse del total. */
export function nextVisibleCount(
  current: number,
  total: number,
  pageSize: number = LIST_PAGE_SIZE,
): number {
  const clamped = Math.max(0, current);
  const page = Math.max(1, Math.trunc(pageSize));
  if (clamped >= total) return total;
  return Math.min(clamped + page, total);
}

/** ¿Quedan items por revelar? */
export function hasMore(total: number, visible: number): boolean {
  return visible < total;
}

/** Corta `items` al límite visible (no muta el arreglo original). */
export function sliceToLimit<T>(items: T[], limit: number): T[] {
  return items.slice(0, limit);
}

function html(config: Record<string, string>, localAuthUrl: string | null): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fintecia — Conectar</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Ccircle cx='24' cy='24' r='22' fill='%23495D92'/%3E%3Cpath d='M13 32c4-1 7-6 9.5-12.5 1.6-4.6 5.2-6 7.3-3.9 2.3 2.3-1.6 7.2-5.2 10.3-2.6 2.3-1 4.2 2.1 3.1s5.2-3.1 7.3-5.2' fill='none' stroke='%23fff' stroke-width='4.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<style>
  :root {
    --brand: #0B57D0;
    --brand-hover: #0842A0;
    --bg: #F6F8FC;
    --card: #FFFFFF;
    --text: #1F2937;
    --muted: #6B7280;
    --border: #E5E7EB;
    --success: #1B873B;
    --success-bg: #EAF6EE;
    --error: #B3261E;
    --error-bg: #FBECEB;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: var(--bg);
    color: var(--text);
    min-height: 100vh;
    display: flex; align-items: center; justify-content: center;
    padding: 24px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    box-shadow: 0 8px 32px rgba(11, 87, 208, 0.08);
    max-width: 440px; width: 100%;
    padding: 36px 32px 32px;
  }
  .logo {
    width: 40px; height: 40px; border-radius: 10px;
    background: var(--brand); color: #fff;
    display: flex; align-items: center; justify-content: center;
    font-weight: 800; font-size: 18px; margin-bottom: 16px;
  }
  h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); font-size: 14px; line-height: 1.5; margin: 6px 0 28px; }
  .step { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 24px 0 10px; }
  .btn {
    display: flex; align-items: center; justify-content: center; gap: 10px;
    width: 100%; padding: 12px 16px; border-radius: 10px;
    font-size: 15px; font-weight: 600; font-family: inherit; cursor: pointer;
    border: 1px solid var(--border); background: #fff; color: var(--text);
    transition: background .15s, border-color .15s;
  }
  .btn:hover { background: #F3F6FC; border-color: #CBD5E1; }
  .btn-primary { background: var(--brand); border-color: var(--brand); color: #fff; }
  .btn-primary:hover { background: var(--brand-hover); border-color: var(--brand-hover); }
  .g { width: 18px; height: 18px; }
  label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
  .file, input[type="password"] {
    width: 100%; padding: 10px 12px; border: 1px solid var(--border);
    border-radius: 8px; font-size: 14px; margin-bottom: 16px; background: #fff;
    color: var(--text); font-family: inherit;
  }
  input[type="file"] { padding: 8px; color: var(--muted); }
  input[type="file"]::file-selector-button {
    border: 1px solid var(--border); border-radius: 6px; background: #F3F6FC;
    padding: 6px 12px; margin-right: 10px; font-size: 13px; font-weight: 600;
    cursor: pointer; color: var(--text); font-family: inherit;
  }
  .status {
    display: none; margin-top: 14px; padding: 12px 14px; border-radius: 8px;
    font-size: 14px; line-height: 1.4; word-break: break-word;
  }
  .status.show { display: block; }
  .status.ok { background: var(--success-bg); color: var(--success); }
  .status.err { background: var(--error-bg); color: var(--error); }
  .status.info { background: #EDF3FC; color: var(--brand); }
  .hint { font-size: 12px; color: var(--muted); line-height: 1.5; margin-top: 18px; }
  .divider { border: none; border-top: 1px solid var(--border); margin: 20px 0 0; }
  .efirma-item { border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
  .efirma-rfc { font-weight: 700; font-size: 15px; }
  .efirma-status { font-size: 13px; margin: 4px 0 10px; }
  .efirma-status.ok { color: var(--success); }
  .efirma-status.warn { color: #B45309; }
  .autoemit-toggle { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; margin: 6px 0; cursor: pointer; color: var(--text); }
  .autoemit-toggle input { width: auto; margin: 0; }
  input[type="number"], input[type="date"], select {
    width: 100%; padding: 10px 12px; border: 1px solid var(--border);
    border-radius: 8px; font-size: 14px; margin-bottom: 16px; background: #fff;
    color: var(--text); font-family: inherit;
  }
  .modal-overlay {
    position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45);
    display: flex; align-items: center; justify-content: center;
    padding: 24px; z-index: 50;
  }
  .modal-card {
    background: var(--card); border: 1px solid var(--border);
    border-radius: 16px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
    max-width: 440px; width: 100%; padding: 28px 24px 24px;
    max-height: 90vh; overflow: auto;
  }
</style>
</head><body>
<div class="card">
  <div id="screenLogin">
  <div class="logo">F</div>
  <h1>Conecta tu cuenta</h1>
  <p class="subtitle">Inicia sesión con Google para continuar. Tus llaves nunca salen de esta máquina.</p>

  <button id="signin" class="btn">
    <svg class="g" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"/><path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.28a12 12 0 0 0 0 10.78l4.01-3.1z"/><path fill="#EA4335" d="M12 4.76c1.76 0 3.34.6 4.58 1.79l3.44-3.44A11.98 11.98 0 0 0 1.28 6.61l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76z"/></svg>
    Iniciar sesión con Google
  </button>
  <div id="authStatus" class="status"></div>
  </div>

  <div id="screenList" style="display:none">
  <div class="logo">F</div>
  <h1>Tus e-firmas</h1>
  <p class="subtitle">Estas son las e-firmas guardadas en esta máquina.</p>
  <div id="efirmaList"></div>
  <button id="addFirma" class="btn btn-primary">Agregar otra e-firma</button>
  <button id="openRecurring" class="btn" style="margin-top:12px">Facturas recurrentes</button>
  <button id="openEmitidas" class="btn" style="margin-top:12px">Facturas por cobrar (PPD)</button>
  <div style="margin-top:20px; text-align:left">
    <h3 style="margin:0 0 4px">Foliado (opcional)</h3>
    <p class="hint" style="margin:0 0 10px">Serie y folio consecutivo de tus comprobantes. Si lo dejás vacío, usamos la serie "A" y arrancamos en 1.</p>
    <label for="folioSerie">Serie</label>
    <input id="folioSerie" type="text" maxlength="25" placeholder="A">
    <label for="folioInicial">Folio inicial</label>
    <input id="folioInicial" type="number" min="1" step="1" placeholder="1">
    <button id="saveFolio" class="btn" style="margin-top:10px">Guardar foliado</button>
    <div id="folioOut" class="status"></div>
  </div>
  <p class="hint">Ya puedes cerrar esta ventana y volver al agente para pedir tus facturas.</p>
  <div id="listOut" class="status"></div>
  </div>

  <div id="screenAdd" style="display:none">
  <div class="logo">F</div>
  <h1>Conecta tu e-firma</h1>
  <p class="subtitle">Sube tu certificado y llave privada para que el agente pueda descargar tus facturas.</p>
  <form id="f">
    <label for="cer">Certificado (.cer)</label>
    <input class="file" id="cer" type="file" accept=".cer,.pem,.crt">
    <label for="key">Llave privada (.key)</label>
    <input class="file" id="key" type="file" accept=".key,.pem">
    <label for="pass">Contraseña de la llave</label>
    <input id="pass" type="password" autocomplete="off" placeholder="••••••••">
    <button type="submit" class="btn btn-primary">Guardar e-firma</button>
  </form>
  <button id="backToList" class="btn" style="margin-top:12px">← Volver</button>
  <div id="out" class="status"></div>
  <p class="hint">La contraseña se guarda solo en el keyring del sistema (llaves del OS) para firmar tus descargas. Nunca se sube ni sale de esta máquina.</p>
  </div>

  <div id="screenRecurring" style="display:none">
  <div class="logo">F</div>
  <h1>Mis recurrentes</h1>
  <p class="subtitle">Facturas que se repiten cada período. La configuración se sincroniza con tu cuenta (multi-máquina); la firma queda en tu máquina.</p>
  <button id="newRecurring" class="btn btn-primary" style="margin-top:12px">+ Nueva recurrente</button>
  <button id="approveDue" class="btn btn-primary" style="margin-top:12px;display:none">Aprobar pendientes</button>
  <div id="recurringList"></div>
  <button id="backToEfirmas" class="btn" style="margin-top:12px">← Volver</button>
  <div id="recurringOut" class="status"></div>
  </div>

  <div id="recurringModal" class="modal-overlay" style="display:none">
  <div class="modal-card">
    <h1>Nueva recurrente</h1>
    <p class="subtitle">Programá una factura que se repite cada período.</p>
    <label for="recReceptor">RFC del cliente (receptor)</label>
    <input id="recReceptor" type="text" autocomplete="off" maxlength="13">
    <label for="recNombre">Razón social</label>
    <input id="recNombre" type="text" autocomplete="off">
    <label for="recMonto">Monto</label>
    <input id="recMonto" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00">
    <label for="recConcepto">Concepto</label>
    <input id="recConcepto" type="text" autocomplete="off" placeholder="Servicio recurrente">
    <label for="recFrequency" style="margin-top:16px">Frecuencia</label>
    <select id="recFrequency">
      <option value="mensual">Mensual</option>
      <option value="quincenal">Quincenal</option>
      <option value="trimestral">Trimestral</option>
      <option value="anual">Anual</option>
    </select>
    <label for="recDay">Día del mes</label>
    <input id="recDay" type="number" min="1" max="31" inputmode="numeric" value="15">
    <label class="autoemit-toggle" style="margin-top:16px">
      <input id="recAutoEmit" type="checkbox">
      <span>Auto-emitir al vencer</span>
    </label>
    <button id="recSubmit" class="btn btn-primary" style="margin-top:16px">Crear recurrente</button>
    <button id="recCancel" class="btn">Cancelar</button>
    <div id="recOut" class="status"></div>
  </div>
  </div>

  <div id="screenEmitidas" style="display:none">
  <div class="logo">F</div>
  <h1>Facturas por cobrar (PPD)</h1>
  <p class="subtitle">Facturas emitidas con método de pago PPD. Registrá un pago para emitir su REC.</p>
  <div id="emitidasList"></div>
  <button id="backToEfirmasFromEmitidas" class="btn" style="margin-top:12px">← Volver</button>
  <div id="emitidasOut" class="status"></div>
  </div>
</div>

<div id="pagoModal" class="modal-overlay" style="display:none">
  <div class="modal-card">
    <h1>Registrar pago</h1>
    <p class="subtitle" id="pagoFacturaInfo"></p>
    <label for="pagoMonto">Monto</label>
    <input id="pagoMonto" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00">
    <button id="pagoMontoTotal" class="btn" style="margin-top:0">Usar total de la factura</button>
    <label for="pagoFecha" style="margin-top:16px">Fecha de pago</label>
    <input id="pagoFecha" type="date">
    <label for="pagoForma">Forma de pago</label>
    <select id="pagoForma">
      <option value="01">01 — Efectivo</option>
      <option value="02">02 — Cheque nominativo</option>
      <option value="03" selected>03 — Transferencia electrónica de fondos</option>
      <option value="04">04 — Tarjeta de crédito</option>
      <option value="28">28 — Tarjeta de débito</option>
      <option value="99">99 — Por definir</option>
    </select>
    <button id="pagoGuardar" class="btn btn-primary" style="margin-top:16px">Guardar</button>
    <button id="pagoCancelar" class="btn" style="margin-top:12px">Cancelar</button>
    <div id="pagoOut" class="status"></div>
  </div>
</div>

<div id="inputModal" class="modal-overlay" style="display:none" role="dialog" aria-modal="true" aria-labelledby="inputModalTitle">
  <div class="modal-card">
    <h1 id="inputModalTitle"></h1>
    <p class="subtitle" id="inputModalSubtitle"></p>
    <label id="inputModalLabel" for="inputModalInput"></label>
    <input id="inputModalInput" type="text" autocomplete="off">
    <button id="inputModalConfirm" class="btn btn-primary" style="margin-top:16px">Confirmar</button>
    <button id="inputModalCancel" class="btn" style="margin-top:12px">Cancelar</button>
    <div id="inputModalOut" class="status"></div>
  </div>
</div>

<script src="https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/10.14.0/firebase-auth-compat.js"></script>
<script>
firebase.initializeApp(${JSON.stringify(config)});
${localAuthUrl ? `firebase.auth().useEmulator(${JSON.stringify(localAuthUrl)});` : ''}
const auth = firebase.auth();

const $ = (id) => document.getElementById(id);
const status = (el, text, kind) => { el.textContent = text; el.className = "status show " + kind; };

// Paginación de listados (regla 6): límite + "Mostrar más", sin crecer sin
// control. LIST_PAGE_SIZE se exporta de este mismo módulo (fuente única,
// compartida con los tests de test/onboard/pagination.test.ts).
const LIST_PAGE_SIZE = ${LIST_PAGE_SIZE};
function appendShowMore(container, visible, total, reveal) {
  if (visible >= total) return;
  const more = document.createElement("button");
  more.className = "btn";
  more.style.marginTop = "8px";
  more.textContent = "Mostrar más (" + (total - visible) + " restantes)";
  more.addEventListener("click", () => reveal());
  container.appendChild(more);
}

// Input inline (reemplaza window.prompt) — affordance + a11y (reglas 3,5,7).
let inputModalSubmit = null; // (value) => void | Promise<void>
function openInputModal(opts) {
  $("inputModalTitle").textContent = opts.title;
  $("inputModalSubtitle").textContent = opts.subtitle || "";
  $("inputModalLabel").textContent = opts.label;
  const inp = $("inputModalInput");
  inp.type = opts.type || "text";
  inp.value = opts.value !== undefined ? opts.value : "";
  inp.placeholder = opts.placeholder || "";
  if (opts.inputMode) inp.setAttribute("inputmode", opts.inputMode);
  else inp.removeAttribute("inputmode");
  if (opts.step) inp.setAttribute("step", opts.step);
  else inp.removeAttribute("step");
  const out = $("inputModalOut");
  out.textContent = "";
  out.className = "status";
  inputModalSubmit = opts.onSubmit;
  $("inputModal").style.display = "flex";
  inp.focus();
}
function closeInputModal() {
  $("inputModal").style.display = "none";
  inputModalSubmit = null;
}
$("inputModalCancel").addEventListener("click", closeInputModal);
$("inputModalConfirm").addEventListener("click", async () => {
  if (!inputModalSubmit) return;
  await inputModalSubmit($("inputModalInput").value);
});
$("inputModalInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); $("inputModalConfirm").click(); }
  else if (e.key === "Escape") { e.preventDefault(); closeInputModal(); }
});

$("signin").addEventListener("click", async () => {
  status($("authStatus"), "Iniciando sesión…", "info");
  try {
    const result = await signIn(auth);
    const idToken = await result.user.getIdToken();
    const refreshToken = result.user.refreshToken;
    const res = await fetch("/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken, refreshToken }),
    });
    const body = await res.json();
    if (body.ok) {
      await refreshList();
    } else {
      status($("authStatus"), "No se pudo iniciar sesión: " + (body.error || "error"), "err");
    }
  } catch (err) {
    status($("authStatus"), "No se pudo iniciar sesión: " + (err.code || err.message || err), "err");
  }
});

// No MFA (TOTP) in the MCP: it's an acquisition channel and read-only, so
// sign-in is a plain Google popup. The user's own Google 2FA (if any) is
// handled by Google, not Fintecia (S3: "Sin MFA en el MCP").
function signIn(a) {
  return a.signInWithPopup(new firebase.auth.GoogleAuthProvider());
}

const read = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] ?? '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(file);
});

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  status($("out"), "Validando…", "info");
  try {
    const cerB64 = await read($("cer").files[0]);
    const keyB64 = await read($("key").files[0]);
    const res = await fetch("/fiel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cerB64, keyB64, password: $("pass").value }),
    });
    const body = await res.json();
    if (body.ok) {
      if (body.passwordPersisted === false) {
        status($("listOut"), "E-firma válida · RFC " + body.rfc + ". PERO no pude guardar la contraseña en el keyring (" + (body.keychainError || "keyring no disponible") + "). Reingrésala en la lista.", "err");
      }
      $("f").reset();
      await refreshList();
    } else {
      status($("out"), "No se pudo validar: " + (body.error || "error"), "err");
    }
  } catch (err) {
    status($("out"), "No se pudo validar: " + String(err), "err");
  }
});

const screens = ["screenLogin", "screenList", "screenAdd", "screenRecurring", "screenEmitidas"];
function showScreen(id) {
  for (const s of screens) $(s).style.display = s === id ? "block" : "none";
}

$("saveFolio").addEventListener("click", async () => {
  const efirmas = (await (await fetch("/efirmas")).json()).efirmas || [];
  const rfc = efirmas[0]?.rfc;
  if (!rfc) { status($("folioOut"), "Carga una e-firma primero.", "err"); return; }
  const serie = $("folioSerie").value.trim();
  const folioInicial = $("folioInicial").value;
  const res = await fetch("/api/folio-config", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      rfc,
      serie: serie || undefined,
      folioInicial: folioInicial ? Number(folioInicial) : undefined,
    }),
  });
  const body = await res.json();
  status(
    $("folioOut"),
    body.ok ? "Foliado guardado (serie " + body.serie + ")." : "Error: " + (body.error || "error"),
    body.ok ? "ok" : "err",
  );
});

async function refreshList() {
  const res = await fetch("/efirmas");
  const body = await res.json();
  const efirmas = body.efirmas || [];
  if (efirmas.length === 0) { showScreen("screenAdd"); return; }
  renderList(efirmas);
  showScreen("screenList");
}

function renderList(efirmas) {
  const el = $("efirmaList");
  let visible = LIST_PAGE_SIZE;
  const draw = () => {
    el.innerHTML = "";
    for (const e of efirmas.slice(0, visible)) {
      const item = document.createElement("div");
      item.className = "efirma-item";
      const rfc = document.createElement("div");
      rfc.className = "efirma-rfc";
      rfc.textContent = e.rfc;
      const st = document.createElement("div");
      st.className = "efirma-status " + (e.hasPassword ? "ok" : "warn");
      st.textContent = e.hasPassword ? "✓ lista para usar" : "⚠ falta la contraseña";
      item.appendChild(rfc);
      item.appendChild(st);
      if (!e.hasPassword) {
        const btn = document.createElement("button");
        btn.className = "btn";
        btn.textContent = "Re-ingresar contraseña";
        btn.addEventListener("click", () => relink(e.rfc));
        item.appendChild(btn);
      }
      el.appendChild(item);
    }
    appendShowMore(el, visible, efirmas.length, () => {
      visible = Math.min(visible + LIST_PAGE_SIZE, efirmas.length);
      draw();
    });
  };
  draw();
}

$("addFirma").addEventListener("click", () => showScreen("screenAdd"));
$("backToList").addEventListener("click", () => refreshList());

async function relink(rfc) {
  openInputModal({
    title: "Re-ingresar contraseña",
    subtitle: "Contraseña de la llave para " + rfc,
    label: "Contraseña de la llave",
    type: "password",
    placeholder: "••••••••",
    onSubmit: async (password) => {
      if (!password) {
        status($("inputModalOut"), "Ingresá la contraseña.", "err");
        return;
      }
      const res = await fetch("/refiel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rfc, password }),
      });
      const body = await res.json();
      if (body.ok && body.passwordPersisted !== false) {
        closeInputModal();
        status($("listOut"), "Contraseña guardada para " + rfc + ".", "ok");
        await refreshList();
      } else if (body.ok) {
        status($("inputModalOut"), "Contraseña válida pero NO pude guardarla en el keyring: " + (body.keychainError || "keyring no disponible"), "err");
      } else {
        status($("inputModalOut"), "No se pudo: " + (body.error || "error"), "err");
      }
    },
  });
}
$("openRecurring").addEventListener("click", () => refreshRecurring());
$("backToEfirmas").addEventListener("click", () => refreshList());
$("newRecurring").addEventListener("click", openRecurringModal);
$("approveDue").addEventListener("click", () => approveRecurring());
$("recCancel").addEventListener("click", closeRecurringModal);
$("recSubmit").addEventListener("click", submitRecurring);

const RECURRING_STATE_LABEL = {
  activa: "Activa",
  pendiente: "Pendiente de aprobación",
  vencida: "Vencida",
  pausada: "Pausada",
};

// Mirror del helper puro recurringUiState.ts (vocabulario S3).
function deriveUiState(rec) {
  if (rec.paused) return "pausada";
  if (rec.estado === "due") {
    if (!rec.nextDueDate) return "pendiente";
    const [y, m] = rec.nextDueDate.split("-").map(Number);
    const end = new Date(Date.UTC(y, m, 0));
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const endNum = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
    return today > endNum ? "vencida" : "pendiente";
  }
  return "activa";
}

async function recurringFetch(action, extra) {
  const efirmas = (await (await fetch("/efirmas")).json()).efirmas || [];
  const rfc = efirmas[0]?.rfc;
  if (!rfc) throw new Error("Carga una e-firma primero.");
  const res = await fetch("/api/recurring-invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ taxpayerRfc: rfc, action, ...extra }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || ("status " + res.status));
  return body;
}

async function refreshRecurring() {
  const efirmas = (await (await fetch("/efirmas")).json()).efirmas || [];
  if (!efirmas[0]?.rfc) { status($("recurringOut"), "Carga una e-firma primero.", "err"); showScreen("screenRecurring"); return; }
  status($("recurringOut"), "Cargando recurrentes…", "info");
  try {
    const body = await recurringFetch("list", {});
    renderRecurring(body.recurring || []);
  } catch (err) {
    renderRecurringError(err);
  }
  showScreen("screenRecurring");
}

function renderRecurring(list) {
  const el = $("recurringList");
  if (!list || list.length === 0) {
    el.innerHTML = "";
    status($("recurringOut"), "No tenés recurrentes todavía.", "info");
    $("approveDue").style.display = "none";
    const cta = document.createElement("button");
    cta.className = "btn btn-primary";
    cta.textContent = "Creá tu primera recurrente";
    cta.addEventListener("click", openRecurringModal);
    el.appendChild(cta);
    return;
  }
  // Botón batch: solo las "pendientes de aprobación" (due dentro del buffer de
  // emisión). Las "vencidas" NO entran: se deciden una a una (S8).
  const pendientes = list.filter((r) => deriveUiState(r) === "pendiente").length;
  const approveAllBtn = $("approveDue");
  if (pendientes > 0) {
    approveAllBtn.style.display = "";
    approveAllBtn.textContent = "Aprobar " + pendientes + " pendientes";
  } else {
    approveAllBtn.style.display = "none";
  }
  let visible = LIST_PAGE_SIZE;
  const draw = () => {
    el.innerHTML = "";
    for (const rec of list.slice(0, visible)) {
      const item = document.createElement("div");
      item.className = "efirma-item";
      const name = document.createElement("div");
      name.className = "efirma-rfc";
      name.textContent = rec.receptorNombre || rec.receptorRfc;
      item.appendChild(name);

      const st = deriveUiState(rec);
      const badge = document.createElement("div");
      badge.className = "efirma-status " + (st === "vencida" ? "warn" : st === "pausada" ? "" : "ok");
      badge.textContent = RECURRING_STATE_LABEL[st] || st;
      item.appendChild(badge);

      const detail = document.createElement("div");
      detail.className = "hint";
      detail.textContent =
        "$" + rec.monto + " · " + (rec.concepto || "—") +
        (rec.nextDueDate ? " · próxima: " + rec.nextDueDate : "");
      item.appendChild(detail);

      const actions = document.createElement("div");
      actions.style.marginTop = "8px";
      // Aprobación individual (S8): "pendiente" = aprobar; "vencida" = emitir
      // tarde (una a una, fuera del batch).
      if (st === "pendiente" || st === "vencida") {
        const approveBtn = document.createElement("button");
        approveBtn.className = "btn btn-primary";
        approveBtn.textContent = st === "vencida" ? "Emitir tarde" : "Aprobar";
        approveBtn.addEventListener("click", () => approveRecurring(rec.id));
        actions.appendChild(approveBtn);
      }
      const pauseBtn = document.createElement("button");
      pauseBtn.className = "btn";
      pauseBtn.textContent = rec.paused ? "Reanudar" : "Pausar";
      pauseBtn.addEventListener("click", () => togglePause(rec));
      actions.appendChild(pauseBtn);
      const editBtn = document.createElement("button");
      editBtn.className = "btn";
      editBtn.textContent = "Editar monto";
      editBtn.addEventListener("click", () => editAmount(rec));
      actions.appendChild(editBtn);
      const delBtn = document.createElement("button");
      delBtn.className = "btn";
      delBtn.textContent = "Eliminar";
      delBtn.addEventListener("click", () => deleteRecurring(rec));
      actions.appendChild(delBtn);
      item.appendChild(actions);

      el.appendChild(item);
    }
    appendShowMore(el, visible, list.length, () => {
      visible = Math.min(visible + LIST_PAGE_SIZE, list.length);
      draw();
    });
  };
  draw();
  status($("recurringOut"), "", "info");
}

function renderRecurringError(err) {
  $("recurringList").innerHTML = "";
  status($("recurringOut"), "No se pudo cargar: " + (err.message || err), "err");
  const retry = document.createElement("button");
  retry.className = "btn";
  retry.textContent = "Reintentar";
  retry.addEventListener("click", refreshRecurring);
  $("recurringList").appendChild(retry);
}

// Aprobación explícita (S8): sin "id" emite el lote de "pendientes"; con "id"
// emite solo esa recurrente (la "vencida" = emitir tarde). El motor corre local
// (firma CSD en máquina) vía /api/recurring-emit.
async function approveRecurring(id) {
  const efirmas = (await (await fetch("/efirmas")).json()).efirmas || [];
  const rfc = efirmas[0]?.rfc;
  if (!rfc) { status($("recurringOut"), "Carga una e-firma primero.", "err"); return; }
  status($("recurringOut"), id ? "Emitiendo recurrente…" : "Aprobando pendientes…", "info");
  try {
    const res = await fetch("/api/recurring-emit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ taxpayerRfc: rfc, ...(id ? { id } : {}) }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || ("status " + res.status));
    const results = body.results || [];
    const emitidas = results.filter((r) => r.status === "emitted").length;
    const fallos = results.filter((r) => r.status !== "emitted");
    if (id) {
      status(
        $("recurringOut"),
        emitidas === 1
          ? "Aprobada y emitida."
          : "No se pudo emitir: " + (fallos[0]?.error || "revisá los datos"),
        emitidas === 1 ? "ok" : "err",
      );
    } else {
      status(
        $("recurringOut"),
        emitidas === results.length
          ? "Aprobadas " + emitidas + " de " + results.length + "."
          : "Emitidas " + emitidas + " de " + results.length + " · " + fallos.length + " con error.",
        fallos.length ? "err" : "ok",
      );
    }
    refreshRecurring();
  } catch (err) {
    status($("recurringOut"), "No se pudo: " + (err.message || err), "err");
  }
}

async function togglePause(rec) {
  const action = rec.paused ? "resume" : "pause";
  try {
    await recurringFetch(action, { id: rec.id });
    status($("recurringOut"), rec.paused ? "Reanudada." : "Pausada (advisory: pausar no exime de expedir).", "ok");
    refreshRecurring();
  } catch (err) {
    status($("recurringOut"), "No se pudo: " + (err.message || err), "err");
  }
}

function editAmount(rec) {
  const receptor = rec.receptorNombre || rec.receptorRfc;
  openInputModal({
    title: "Editar monto",
    subtitle: "Nuevo monto para " + receptor,
    label: "Monto",
    type: "number",
    inputMode: "decimal",
    step: "0.01",
    value: String(rec.monto ?? ""),
    onSubmit: async (value) => {
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount <= 0) {
        status($("inputModalOut"), "Monto inválido.", "err");
        return;
      }
      try {
        await recurringFetch("update", { id: rec.id, monto: amount });
        closeInputModal();
        status($("recurringOut"), "Monto actualizado.", "ok");
        refreshRecurring();
      } catch (err) {
        status($("inputModalOut"), "No se pudo: " + (err.message || err), "err");
      }
    },
  });
}

function deleteRecurring(rec) {
  const receptor = rec.receptorNombre || rec.receptorRfc;
  openInputModal({
    title: "Eliminar recurrente",
    subtitle:
      "Eliminar " + receptor + " solo detiene los ciclos futuros; las facturas ya emitidas NO se borran. " +
      "CFF art. 30: los XML timbrados viven solo en tu máquina — la retención de 5 años es tu responsabilidad.",
    label: "Escribí ELIMINAR para confirmar",
    type: "text",
    value: "",
    onSubmit: async (value) => {
      if (value.trim().toUpperCase() !== "ELIMINAR") {
        status($("inputModalOut"), "Escribí ELIMINAR para confirmar.", "err");
        return;
      }
      try {
        await recurringFetch("delete", { id: rec.id });
        closeInputModal();
        status($("recurringOut"), "Recurrente eliminada (historial intacto).", "ok");
        refreshRecurring();
      } catch (err) {
        status($("inputModalOut"), "No se pudo: " + (err.message || err), "err");
      }
    },
  });
}

function openRecurringModal() {
  $("recReceptor").value = "";
  $("recNombre").value = "";
  $("recMonto").value = "";
  $("recConcepto").value = "";
  $("recFrequency").value = "mensual";
  $("recDay").value = "15";
  $("recAutoEmit").checked = false;
  $("recOut").textContent = "";
  $("recOut").className = "status";
  $("recurringModal").style.display = "flex";
  $("recReceptor").focus();
}

function closeRecurringModal() {
  $("recurringModal").style.display = "none";
}

async function submitRecurring() {
  const receptorRfc = $("recReceptor").value.trim().toUpperCase();
  const monto = Number($("recMonto").value);
  const concepto = $("recConcepto").value.trim();
  const dayOfMonth = Number($("recDay").value);
  if (!receptorRfc) { status($("recOut"), "RFC requerido.", "err"); return; }
  if (!Number.isFinite(monto) || monto <= 0) { status($("recOut"), "Monto inválido.", "err"); return; }
  if (!concepto) { status($("recOut"), "Concepto requerido.", "err"); return; }
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) { status($("recOut"), "Día del mes 1–31.", "err"); return; }
  try {
    await recurringFetch("create", {
      receptorRfc,
      receptorNombre: $("recNombre").value.trim(),
      monto,
      concepto,
      frequency: $("recFrequency").value,
      dayOfMonth,
      autoEmit: $("recAutoEmit").checked,
    });
    closeRecurringModal();
    status($("recurringOut"), "Recurrente creada.", "ok");
    refreshRecurring();
  } catch (err) {
    status($("recOut"), "No se pudo: " + (err.message || err), "err");
  }
}

$("openEmitidas").addEventListener("click", () => refreshEmitidas());
$("backToEfirmasFromEmitidas").addEventListener("click", () => refreshList());

let pagoFactura = null; // { uuid, total, saldoInsoluto }

const fmtMonto = (n) => (Number(n) || 0).toFixed(2);
const hoyYmd = () => {
  const d = new Date();
  const pad = (x) => String(x).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};

async function refreshEmitidas() {
  status($("emitidasOut"), "Buscando facturas PPD…", "info");
  const res = await fetch("/api/facturas-ppd");
  if (res.status === 401) {
    status($("emitidasOut"), "Inicia sesión primero.", "err");
    showScreen("screenEmitidas");
    return;
  }
  const body = await res.json();
  renderEmitidas(body.facturas || []);
  showScreen("screenEmitidas");
}

function renderEmitidas(facturas) {
  const el = $("emitidasList");
  if (facturas.length === 0) {
    el.innerHTML = "";
    status($("emitidasOut"), "No hay facturas PPD emitidas todavía.", "info");
    return;
  }
  let visible = LIST_PAGE_SIZE;
  const draw = () => {
    el.innerHTML = "";
    for (const f of facturas.slice(0, visible)) {
      const item = document.createElement("div");
      item.className = "efirma-item";
      const name = document.createElement("div");
      name.className = "efirma-rfc";
      name.textContent = (f.receptorNombre || f.receptorRfc) + " · " + f.receptorRfc;
      const detail = document.createElement("div");
      detail.className = "efirma-status";
      detail.textContent = "total $" + fmtMonto(f.total) + " · saldo $" + fmtMonto(f.saldoInsoluto);
      const btn = document.createElement("button");
      btn.className = "btn btn-primary";
      btn.textContent = "Registrar pago";
      btn.addEventListener("click", () => abrirPago(f));
      item.appendChild(name);
      item.appendChild(detail);
      item.appendChild(btn);
      el.appendChild(item);
    }
    appendShowMore(el, visible, facturas.length, () => {
      visible = Math.min(visible + LIST_PAGE_SIZE, facturas.length);
      draw();
    });
  };
  draw();
  status($("emitidasOut"), "", "info");
}

function abrirPago(factura) {
  pagoFactura = factura;
  $("pagoFacturaInfo").textContent =
    "Factura " + factura.uuid + " — saldo $" + fmtMonto(factura.saldoInsoluto);
  $("pagoMonto").value = "";
  $("pagoFecha").value = hoyYmd();
  $("pagoForma").value = "03";
  status($("pagoOut"), "", "info");
  $("pagoModal").style.display = "flex";
}

function cerrarPago() {
  $("pagoModal").style.display = "none";
  pagoFactura = null;
}

$("pagoMontoTotal").addEventListener("click", () => {
  if (pagoFactura) $("pagoMonto").value = pagoFactura.saldoInsoluto;
});
$("pagoCancelar").addEventListener("click", cerrarPago);
$("pagoGuardar").addEventListener("click", async () => {
  if (!pagoFactura) return;
  const monto = Number($("pagoMonto").value);
  const fechaPago = $("pagoFecha").value;
  const formaDePagoP = $("pagoForma").value;
  status($("pagoOut"), "Emitiendo REC…", "info");
  try {
    const res = await fetch("/api/registrar-pago", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ facturaUuid: pagoFactura.uuid, monto, fechaPago, formaDePagoP }),
    });
    const body = await res.json();
    if (body.ok) {
      cerrarPago();
      await refreshEmitidas();
      status($("emitidasOut"), "REC emitido · UUID " + body.uuid, "ok");
    } else {
      status($("pagoOut"), "No se pudo: " + (body.error || "error"), "err");
    }
  } catch (err) {
    status($("pagoOut"), "No se pudo: " + String(err), "err");
  }
});
</script></body></html>`;
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) body += chunk as string;
  return body;
}

/** Lee el puerto fijo de la webapp desde `config.json` (fallback = puerto fijo por defecto). */
const DEFAULT_WEBAPP_PORT = 3210;
function readWebappPort(): number {
  // Override por env (tests): 0 = puerto efímero (el SO asigna uno libre).
  const env = Number(process.env.FINTECIA_WEBAPP_PORT);
  if (Number.isInteger(env) && env >= 0 && env < 65536) return env;
  try {
    const raw = readFileSync(join(process.cwd(), "config.json"), "utf8");
    const cfg = JSON.parse(raw) as { webappPort?: unknown };
    const p = Number(cfg.webappPort);
    return Number.isInteger(p) && p > 0 && p < 65536 ? p : DEFAULT_WEBAPP_PORT;
  } catch {
    return DEFAULT_WEBAPP_PORT;
  }
}

export async function startOnboardServer(
  store: FielStore,
  session: SessionStore = new SessionStore(),
  onAuth: (s: AuthSession) => void = () => {},
  keychain: Keychain = detectKeychain(process.platform),
  onFielLoaded: () => void = () => {},
  cifrado?: CifradoBinario,
  onPremiumUnlocked?: (rfc: string) => void | Promise<void>,
  autoDownload?: AutoDownloadController,
  recurringStore?: RecurringStore,
  /** Puerto de escucha; default `readWebappPort()`. `0` = efímero (tests). */
  port?: number,
  ignoredCandidatesStore?: IgnoredCandidatesStore,
  /** Telemetría first-party (first_invoice/invoice en la emisión). */
  emit?: TelemetryEmitter,
): Promise<{ server: Server; url: string }> {
  // Carga la sesión persistida del keychain ANTES de servir (sobrevive reinicios
  // del MCP): si ya hay una sesión válida, el usuario no re-loguea al arrancar.
  await session.load(keychain);

  const recurring = recurringStore ?? new FileRecurringStore();
  const ignoredCandidates = ignoredCandidatesStore ?? new FileIgnoredCandidatesStore();
  const folioStore = new FileFolioStore();

  return new Promise((resolve) => {
    // Rate limit de las rutas de mutación (defensa-en-profundidad; el loopback
    // ya está aislado por Host + Origin + session).
    const emitirLimiter = new RateLimiter(30, 60 * 60 * 1000); // 30/hora
    const fielLimiter = new RateLimiter(10, 60 * 60 * 1000); // 10/hora
    const premiumLimiter = new RateLimiter(10, 60 * 60 * 1000); // 10/hora
    const remindersLimiter = new RateLimiter(100, 60 * 60 * 1000); // 100/hora (read)
    const server = createServer(
      async (req: IncomingMessage, res: ServerResponse) => {
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        };

        // idToken fresco (refresca vía refresh token si expiró) para las rutas
        // que reenvían al backend. Sin sesión o refresh fallido → 401.
        const requireFreshIdToken = async (): Promise<string | null> => {
          const fresh = await session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey);
          if (!fresh) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return null;
          }
          return fresh;
        };

        // Only accept loopback Host headers — rejects DNS-rebinding (a malicious
        // domain resolving to 127.0.0.1 would carry a foreign Host and must not
        // reach the token/FIEL endpoints). The onboarding page always hits
        // 127.0.0.1:<port> or localhost:<port>.
        const host = req.headers.host ?? "";
        if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) {
          send(403, { ok: false, error: "forbidden host" });
          return;
        }

        // Anti-CSRF: rechaza requests con un Origin externo (no-loopback). Un
        // navegador en una página maliciosa mandaría Origin=http://evil.com a un
        // POST a 127.0.0.1; el Host check no alcanza (el Host sí es loopback).
        // Sin Origin (clientes no-navegador, p.ej. el propio MCP), se permite.
        if (!isLoopbackOrigin(req.headers.origin)) {
          send(403, { ok: false, error: "forbidden origin" });
          return;
        }

        // GET /efirmas va ANTES del static serve (SPA fallback): si no, el fallback
        // de la webapp devuelve index.html y tapa este endpoint (mismo-origin).
        if (req.method === "GET" && req.url === "/efirmas") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          const rfcs = await store.list();
          const efirmas: Array<{
            rfc: string;
            tipo: CredencialTipo;
            razonSocial: string | null;
            validTo: string | null;
            hasPassword: boolean;
          }> = [];
          for (const rfc of rfcs) {
            for (const tipo of ["fiel", "csd"] as const) {
              const creds = await store.load(rfc, tipo);
              if (!creds) continue;
              efirmas.push({
                rfc,
                tipo,
                razonSocial: extractRazonSocial(creds.certPem),
                validTo: extractValidTo(creds.certPem),
                hasPassword: (await keychain.get(fielKeychainKey(rfc, tipo))) !== null,
              });
            }
          }
          send(200, { efirmas });
          return;
        }

        // Sirve el build web de Expo (gateway dual) si está configurado. Same-origin
        // con los endpoints de abajo → la webapp hace fetch relativo (/auth, /fiel).
        // `FINTECIA_WEBAPP_DIST` pisa la seed empaquetada (override para desarrollo).
        const webappDist = resolveWebappDist(bundledWebappDist());
        if (req.method === "GET" && webappDist) {
          if (await tryServeStatic(webappDist, req.url ?? "/", res)) return;
        }

        if (req.method === "GET" && req.url === "/") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          res.end(
            html(
              FIREBASE_WEB_CONFIG as Record<string, string>,
              isLocal ? AUTH_EMULATOR_URL : null,
            ),
          );
          return;
        }

        if (req.method === "POST" && req.url === "/auth") {
          try {
            const { idToken, refreshToken } = JSON.parse(await readBody(req)) as {
              idToken: string;
              refreshToken: string;
            };
            if (!idToken || !refreshToken) {
              send(400, { ok: false, error: "missing tokens" });
              return;
            }
            const s = { idToken, refreshToken };
            session.set(s);
            // Persiste en el keychain para sobrevivir reinicios del MCP
            // (best-effort: sin keyring, la sesión queda solo en memoria).
            await session.persist(keychain);
            onAuth(s);
            send(200, { ok: true });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        if (req.method === "POST" && req.url === "/fiel") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          if (!fielLimiter.allow()) {
            send(429, { ok: false, error: "rate_limit_exceeded" });
            return;
          }
          try {
            const { cerB64, keyB64, password, tipo } = JSON.parse(await readBody(req)) as {
              cerB64: string;
              keyB64: string;
              password: string;
              tipo?: unknown;
            };
            // No coercion silenciosa: solo "fiel" (default) o "csd"; otro valor es
            // un typo del caller (p.ej. "CSD") que no debe guardarse como e-firma.
            if (tipo !== undefined && tipo !== "fiel" && tipo !== "csd") {
              send(400, { ok: false, error: 'invalid tipo (use "fiel" or "csd")' });
              return;
            }
            const credTipo: CredencialTipo = tipo === "csd" ? "csd" : "fiel";
            const cer = decodeFileForFiel(cerB64, 'cert');
            const key = decodeFileForFiel(keyB64, 'key');
            const info = credTipo === "csd" ? inspectCsd(cer, key, password) : inspectFiel(cer, key, password).info;
            await store.store({ rfc: info.rfc, tipo: credTipo, certPem: info.pem, keyPem: key });
            // Activation telemetry: credencial validada (Autentica analog) y
            // guardada. Tipo-aware: fiel_configured (e-firma) o csd_configured (CSD).
            if (credTipo === "csd") {
              emit?.("csd_configured");
            } else {
              onFielLoaded();
            }
            // Vincular el taxpayer en el backend (best-effort) para que las
            // features (gastos, deducciones, recordatorios) encuentren el
            // registro. Un fallo acá no bloquea el alta de la e-firma.
            const linkToken = await session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey);
            if (linkToken) {
              void fetch(`${API_BASE_URL}/api/v1/mcp/taxpayer/link`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  authorization: `Bearer ${linkToken}`,
                },
                // #197: adjunta la identidad del funnel (installId ↔ uid ↔ channel).
                body: JSON.stringify({
                  rfc: info.rfc,
                  razonSocial: info.razonSocial ?? undefined,
                  ...linkIdentityPayload(getInstallId(), getInstallRef()),
                }),
              })
                .then((res) => {
                  // Etapa 4 (auth) también en el path directo /fiel (sin taxpayer-setup).
                  if (res.ok) emit?.("login_completed");
                })
                .catch(() => {});
            }
            // The credencial is stored regardless; the keychain write is best-effort
            // and reported separately so the user can act when the keyring is
            // unavailable (instead of a silent "success" that breaks signing).
            let passwordPersisted = true;
            let keychainError: string | null = null;
            try {
              await saveFielPassword(keychain, info.rfc, password, credTipo);
            } catch (err) {
              passwordPersisted = false;
              keychainError = (err as Error).message;
            }
            send(200, { ok: true, rfc: info.rfc, razonSocial: info.razonSocial, validTo: info.validTo, tipo: credTipo, passwordPersisted, keychainError });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        if (req.method === "DELETE" && req.url === "/fiel") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { rfc, tipo } = JSON.parse(await readBody(req)) as {
              rfc: string;
              tipo?: unknown;
            };
            if (tipo !== undefined && tipo !== "fiel" && tipo !== "csd") {
              send(400, { ok: false, error: 'invalid tipo (use "fiel" or "csd")' });
              return;
            }
            const credTipo: CredencialTipo = tipo === "csd" ? "csd" : "fiel";
            const rfcUpper = rfc.trim().toUpperCase();
            await store.remove(rfcUpper, credTipo);
            await keychain.delete(fielKeychainKey(rfcUpper, credTipo));
            send(200, { ok: true });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        if (req.method === "POST" && req.url === "/refiel") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { rfc, password, tipo } = JSON.parse(await readBody(req)) as {
              rfc: string;
              password: string;
              tipo?: unknown;
            };
            const credTipo: CredencialTipo = tipo === "csd" ? "csd" : "fiel";
            const creds = await store.load(rfc, credTipo);
            if (!creds) {
              send(404, { ok: false, error: `No hay credencial guardada para el RFC ${rfc}` });
              return;
            }
            // Re-validate the stored .cer/.key against the re-entered password,
            // then re-persist the password (the keychain write may have failed
            // on the original onboarding).
            const info = credTipo === "csd" ? inspectCsd(creds.certPem, creds.keyPem, password) : inspectFiel(creds.certPem, creds.keyPem, password).info;
            let passwordPersisted = true;
            let keychainError: string | null = null;
            try {
              await saveFielPassword(keychain, info.rfc, password, credTipo);
            } catch (err) {
              passwordPersisted = false;
              keychainError = (err as Error).message;
            }
            send(200, { ok: true, rfc: info.rfc, passwordPersisted, keychainError });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Genera la solicitud de CSD (.sdg) desde la e-firma local: guarda la .key
        // como CSD pendiente y devuelve el .sdg (base64) para subirlo a CertiSAT.
        if (req.method === "POST" && req.url === "/csd-solicitud") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          const fielProvider = new KeychainFielProvider(store, keychain);
          const result = await csdSolicitudRoute({
            readBody: () => readBody(req),
            generar: async (rfc, sucursal, contrasena) => {
              const archivos = await solicitudCsd(
                { rfc, sucursal, contrasena },
                { loadFiel: (r, tipo) => fielProvider.load(r, tipo) },
              );
              // La .key (privada) se guarda local como CSD pendiente; NUNCA se expone.
              await store.storeCsdKey(rfc, derToPem(archivos.key, "ENCRYPTED PRIVATE KEY"));
              // La contraseña del CSD se guarda en el keychain (para completar el
              // CSD con el .cer más tarde, sin re-preguntarla).
              await saveFielPassword(keychain, rfc, contrasena, "csd");
              // Telemetry: la solicitud de CSD (.sdg) se generó (noun_verb #264).
              emit?.("sdg_generated");
              return {
                sdgBase64: Buffer.from(archivos.sdg).toString("base64"),
                nombreSdg: archivos.nombreSdg,
                keyGuardada: true,
              };
            },
          });
          send(result.status, result.body);
          return;
        }

        // Lista los RFCs con un CSD pendiente (la .key guardada, sin .cer).
        if (req.method === "GET" && req.url === "/csd-pendientes") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            send(200, { ok: true, rfcs: await store.listPendingCsd() });
          } catch {
            send(500, { ok: false, error: "no se pudieron listar los CSD pendientes" });
          }
          return;
        }

        // Completa el CSD pendiente: valida el .cer contra la .key ya guardada y
        // lo escribe. El usuario solo sube el .cer (la .key nunca se re-pide).
        if (req.method === "POST" && req.url === "/csd-completar") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { rfc, cerB64 } = JSON.parse(await readBody(req)) as {
              rfc?: unknown;
              cerB64?: unknown;
            };
            const rfcUpper = typeof rfc === "string" ? rfc.trim().toUpperCase() : "";
            if (!rfcUpper || typeof cerB64 !== "string" || !cerB64) {
              send(400, { ok: false, error: "faltan rfc o cerB64" });
              return;
            }
            const keyPem = await store.loadCsdKey(rfcUpper);
            if (!keyPem) {
              send(404, { ok: false, error: `No hay un CSD pendiente para el RFC ${rfcUpper}` });
              return;
            }
            const password = await keychain.get(fielKeychainKey(rfcUpper, "csd"));
            if (password === null) {
              send(400, {
                ok: false,
                error: "No está la contraseña del CSD en el keyring; genera la solicitud de nuevo.",
              });
              return;
            }
            const cer = decodeFileForFiel(cerB64, "cert");
            const info = inspectCsd(cer, keyPem, password);
            if (info.rfc !== rfcUpper) {
              send(400, { ok: false, error: `El .cer es del RFC ${info.rfc}, no de ${rfcUpper}.` });
              return;
            }
            await store.completeCsd(rfcUpper, info.pem);
            // Telemetry: el CSD quedó completo (.cer validado y guardado).
            emit?.("csd_configured");
            send(200, { ok: true, rfc: info.rfc, razonSocial: info.razonSocial, validTo: info.validTo });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy del catálogo de clientes al backend (gateway dual). La webapp le
        // pega acá (same-origin) y el MCP reenvía con el ID token guardado.
        if (req.method === "POST" && req.url === "/api/clients") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/clients`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${idToken}`,
              },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
            if (upstream.status >= 200 && upstream.status < 300) {
              emit?.("client_created");
            }
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // FEP #251 T3 — estado LOCAL de las facturas recurrentes confirmadas
        // (toggle autoEmit + última emisión + drift), para que la UI las muestre
        // junto a los borradores del backend. `drift` usa la misma guard pura
        // que el auto-emit (autoEmit.driftExceeds), así la UI refleja el skip.
        if (req.method === "GET" && req.url === "/api/recurring-local") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const state = await recurring.load();
            send(200, {
              confirmed: state.confirmed.map((rec) => ({
                ...rec,
                drift: driftExceeds(rec),
              })),
            });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // FEP #246 — lista las facturas recurrentes (proxy al backend) y
        // confirmar/ignorar (acción LOCAL sobre el store de recurrentes).
        if (req.method === "POST" && req.url === "/api/recurring-invoices") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/recurring-invoices`, {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${idToken}` },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }
        if (req.method === "POST" && req.url === "/api/recurring-action") {
          // Contrato HTTP extraído (400/404/500) en `recurringActionRoute`.
          const result = await recurringActionRoute({
            readBody: () => readBody(req),
            run: (input) => recurringAction(recurring, input),
          });
          send(result.status, result.body);
          return;
        }

        // Aprobación batch/individual de recurrentes due (FEP #268 S8). Sin
        // `id` emite el lote de "pendientes de aprobación"; con `id` emite solo
        // esa recurrente (la "vencida" = emitir tarde). El motor corre local
        // (firma CSD en la máquina) y hace el claim atómico due→emitted vía
        // backend. Loopback + session + rate limit, igual que /api/emitir.
        if (req.method === "POST" && req.url === "/api/recurring-emit") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          if (!emitirLimiter.allow()) {
            send(429, { ok: false, error: "rate_limit_exceeded" });
            return;
          }
          try {
            const { taxpayerRfc, id } = JSON.parse(await readBody(req)) as {
              taxpayerRfc?: string;
              id?: string;
            };
            const rfc = (taxpayerRfc ?? "").trim().toUpperCase();
            if (!rfc) {
              send(400, { ok: false, error: "taxpayerRfc requerido" });
              return;
            }
            const onlyId =
              typeof id === "string" && id.trim() !== "" ? id.trim() : undefined;
            const result = (await emitDueInvoices(
              {
                fielProvider: new KeychainFielProvider(store, keychain),
                emitidosStore: new FileEmitidosStore(undefined, cifrado),
                folioStore,
                idempotencyStore: new FileIdempotencyStore(),
                recurringStore: recurring,
                emit,
                uploadBaseUrl: API_BASE_URL,
                getAuthToken: async () =>
                  session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
              },
              rfc,
              onlyId,
            )) as { results?: Array<{ status?: string; error?: string }> };
            send(200, { ok: true, results: result.results ?? [] });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Versión instalada vs última de GitHub → la webapp muestra un aviso de
        // actualización del binario (usuario directo, sin agente, no ve stderr).
        if (req.method === "POST" && req.url === "/api/version") {
          try {
            const installed = resolveVersion();
            const latest = await getLatestVersionFromGithub();
            send(200, { installed, latest });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Configura el foliado (Serie + Folio inicial) del contribuyente — control
        // interno. Loopback. El folio consecutivo lo asigna el MCP en cada emisión.
        if (req.method === "POST" && req.url === "/api/folio-config") {
          try {
            const raw = await readBody(req);
            const body = JSON.parse(raw) as {
              rfc?: string;
              serie?: string;
              folioInicial?: number;
            };
            const rfc = (body.rfc ?? "").toUpperCase();
            if (!rfc) {
              send(400, { ok: false, error: "rfc requerido" });
              return;
            }
            await folioStore.configure(rfc, {
              serie:
                body.serie !== undefined && body.serie.trim() !== ""
                  ? body.serie.trim()
                  : undefined,
              folioInicial:
                body.folioInicial !== undefined && Number.isFinite(body.folioInicial)
                  ? Math.max(1, Math.trunc(body.folioInicial))
                  : undefined,
            });
            send(200, { ok: true, serie: await folioStore.getSerie(rfc) });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy del link de taxpayer (onboarding general PF). La webapp le pega
        // acá (same-origin) y el MCP reenvía al backend
        // `POST /api/v1/mcp/taxpayer/link` con el ID token. Captura RFC + razón
        // social + C.P. + régimen fiscal (cualquier contribuyente PF).
        if (req.method === "POST" && req.url === "/api/taxpayer-link") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            // #197: adjunta la identidad del funnel (installId ↔ uid ↔ channel)
            // al body del onboarding antes de reenviarlo al backend.
            const merged = {
              ...(JSON.parse(raw) as Record<string, unknown>),
              ...linkIdentityPayload(getInstallId(), getInstallRef()),
            };
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/taxpayer/link`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify(merged),
            });
            const data = await upstream.json();
            // Etapa 4 del funnel: login + binding completados (el link es el
            // binding installId ↔ uid ↔ channel). Solo tras un link exitoso.
            if (upstream.ok) {
              emit?.("login_completed");
            }
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy de los catálogos SAT (públicos, estáticos) al backend. Sin auth:
        // son datos del SAT, no del taxpayer. La webapp los cachea (localStorage
        // + TTL), así que este proxy solo reenvía.
        if (req.method === "POST" && req.url === "/api/catalogos") {
          try {
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/catalogos`, {
              method: "POST",
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        if (req.method === "POST" && req.url === "/api/catalogos/search") {
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/catalogos/search`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy del resumen anual de deducciones (premium) al backend. La webapp
        // le pega acá (same-origin) y el MCP reenvía con el ID token.
        if (req.method === "POST" && req.url === "/api/deducciones-anual") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/deducciones-anual`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${idToken}`,
              },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy del catálogo de gastos del receptor al backend (FEP #204 T3).
        // La webapp le pega acá (same-origin) y el MCP reenvía con el ID token.
        if (req.method === "POST" && req.url === "/api/gastos") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/gastos`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${idToken}`,
              },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Proxy del listado de recordatorios del receptor al backend (FEP #204 T8).
        // La webapp le pega acá (same-origin) y el MCP reenvía con el ID token.
        if (req.method === "POST" && req.url === "/api/reminders") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          const result = await remindersRoute({
            idToken,
            limiterAllow: () => remindersLimiter.allow(),
            readBody: () => readBody(req),
            forward: async (idToken, body) => {
              const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/reminders`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  authorization: `Bearer ${idToken}`,
                },
                body,
              });
              return { status: upstream.status, body: await upstream.json() };
            },
          });
          send(result.status, result.body);
          return;
        }

        // Candidatos a clientes desde los CFDI emitidos locales, deduplicados
        // contra los clientes YA registrados (backend) y los RFCs ignorados.
        // El front manda `{ taxpayerRfc }`; sin RFC solo se filtra por ignored.
        if (req.method === "POST" && req.url === "/api/candidates") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const body = JSON.parse(await readBody(req)) as { taxpayerRfc?: string };
            const taxpayerRfc =
              typeof body.taxpayerRfc === "string" ? body.taxpayerRfc.trim() : "";

            const index = new CfdiIndexStore({
              downloadsDir: defaultDownloadsDir(),
              indexFile: defaultIndexFile(),
              cifrado,
            });
            const entries = await index.entries();

            // RFCs a excluir: los ya registrados (dedupe W3) + los ignorados (W4).
            const excludeRfcs = new Set<string>(await ignoredCandidates.list());
            if (taxpayerRfc) {
              const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/clients`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ taxpayerRfc, action: "list" }),
              });
              const registered = (await upstream.json()) as unknown;
              if (Array.isArray(registered)) {
                for (const c of registered) {
                  if (c && typeof (c as { rfc?: unknown }).rfc === "string") {
                    excludeRfcs.add((c as { rfc: string }).rfc.trim().toUpperCase());
                  }
                }
              }
            }

            // Deriva + dedupe en UNA fuente (`derivarCandidatos`), igual que el tool.
            send(200, { candidates: derivarCandidatos(entries, excludeRfcs) });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Dismiss de un candidato ("Ignorar"): lo marca LOCALMENTE para que
        // `/api/candidates` no lo vuelva a sugerir (issue #256 W4).
        if (req.method === "POST" && req.url === "/api/candidates/ignore") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { rfc } = JSON.parse(await readBody(req)) as { rfc?: string };
            if (typeof rfc !== "string" || rfc.trim() === "") {
              send(400, { ok: false, error: "rfc requerido" });
              return;
            }
            await ignoredCandidates.add(rfc);
            send(200, { ok: true });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Emisión "facturar en un clic" (gateway dual). El MCP firma local (CSD),
        // sube el XML sellado y el backend timbra, guarda local y devuelve el
        // UUID + PDF (base64).
        if (req.method === "POST" && req.url === "/api/emitir") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          if (!emitirLimiter.allow()) {
            send(429, { ok: false, error: "rate_limit_exceeded" });
            return;
          }
          try {
            const body = JSON.parse(await readBody(req)) as FacturarInput & {
              idempotencyKey?: string;
            };
            const idempotencyKey =
              typeof body.idempotencyKey === "string" && body.idempotencyKey.trim() !== ""
                ? body.idempotencyKey.trim()
                : undefined;

            // Razón social exacta del emisor (perfil fiscal) — best-effort, no
            // bloquea la emisión si el perfil no está.
            const emisorNombre = await fetchRazonSocialEmisor(
              body.emisorRfc,
              () => session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
            );
            if (emisorNombre) {
              body.emisorNombre = emisorNombre;
            }

            const fielProvider = new KeychainFielProvider(store, keychain);
            const result = await emitirFactura(body, idempotencyKey, {
              facturarDeps: {
                loadFiel: (rfc, tipo) => fielProvider.load(rfc, tipo),
                stamp: makeStampViaBackend({
                  baseUrl: API_BASE_URL,
                  taxpayerRfc: body.emisorRfc,
                  getAuthToken: async () => session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
                }),
                emitidosStore: new FileEmitidosStore(undefined, cifrado),
              },
              folioStore,
              idempotencyStore: new FileIdempotencyStore(),
              recurringStore: recurring,
              emit,
              backend: {
                baseUrl: API_BASE_URL,
                getAuthToken: async () => session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
              },
            });

            if (result.idempotentReplay) {
              send(200, {
                ok: true,
                uuid: result.uuid,
                total: result.total,
                idempotentReplay: true,
              });
              return;
            }

            send(200, {
              ok: true,
              uuid: result.uuid,
              total: result.extracto.total,
              serie: result.serie,
              folio: result.folio,
              pdfBase64: result.pdf ? result.pdf.toString("base64") : null,
              pdfError: result.pdfError,
              emailStatus: result.emailStatus,
              emailError: result.emailError,
              uploadStatus: result.uploadStatus,
              uploadError: result.uploadError,
            });
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Desbloqueo de premium (FEP #204, T7/S6): el MCP firma el nonce con la
        // e-firma (FIEL) local y el backend verifica + otorga premium. La `.key`
        // nunca sale de la máquina: solo viaja la firma + el `.cer` (público).
        if (req.method === "POST" && req.url === "/api/premium-unlock") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          const fielProvider = new KeychainFielProvider(store, keychain);
          let unlockedRfc: string | null = null;
          const result = await premiumUnlockRoute({
            idToken,
            limiterAllow: () => premiumLimiter.allow(),
            readBody: () => readBody(req),
            unlock: (rfc) => {
              unlockedRfc = rfc;
              return premiumUnlock(rfc, {
                getNonce: async () => {
                  const res = await fetch(`${API_BASE_URL}/api/v1/mcp/efirma-reto`, {
                    method: "POST",
                    headers: { authorization: `Bearer ${idToken}` },
                  });
                  if (!res.ok) return { ok: false, status: res.status };
                  const body = (await res.json()) as { nonce: string };
                  return { ok: true, status: res.status, nonce: body.nonce };
                },
                loadFiel: (r) => fielProvider.load(r, "fiel"),
                sign: signNonce,
                verify: async ({ nonce, firmaBase64, cerBase64 }) => {
                  const res = await fetch(`${API_BASE_URL}/api/v1/mcp/efirma-verificar`, {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      authorization: `Bearer ${idToken}`,
                    },
                    body: JSON.stringify({ nonce, firmaBase64, cerBase64 }),
                  });
                  return { status: res.status, body: await res.json() };
                },
              });
            },
          });
          send(result.status, result.body);
          // Auto-track: tras desbloquear premium (e-firma probada), disparar la
          // descarga de los CFDI del RFC (best-effort, fire-and-forget). El
          // backend ya tiene el RFC vinculado vía `runDownloadJob`.
          if (result.status >= 200 && result.status < 300 && onPremiumUnlocked && unlockedRfc) {
            void Promise.resolve(onPremiumUnlocked(unlockedRfc)).catch(() => {});
          }
          return;
        }

        // Perfil fiscal legible (S3): el MCP reenvía al backend `/api/v1/mcp/profile`
        // (readRaw, por uid) y devuelve los taxpayers vinculados con razón social,
        // regimen(es) y C.P.
        if (req.method === "POST" && req.url === "/api/profile") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/profile`, {
              method: "POST",
              headers: { authorization: `Bearer ${idToken}` },
              body: JSON.stringify({}),
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Métricas financieras (S5): el MCP reenvía al backend
        // `/api/v1/mcp/financials` con el RFC del taxpayer activo. El backend
        // materializa; la webapp solo lee.
        if (req.method === "POST" && req.url === "/api/financials") {
          const idToken = await requireFreshIdToken();
          if (!idToken) return;
          try {
            const raw = await readBody(req);
            const upstream = await fetch(`${API_BASE_URL}/api/v1/mcp/financials`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${idToken}`,
              },
              body: raw,
            });
            const data = await upstream.json();
            send(upstream.status, data);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // CFDI list/search local (S6): metadata del índice local (sin backend).
        if (req.method === "POST" && req.url === "/api/cfdi") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { query = "", limit = 100, rfc } = JSON.parse(await readBody(req)) as {
              query?: string;
              limit?: number;
              rfc?: string;
            };
            const index = new CfdiIndexStore({
              downloadsDir: defaultDownloadsDir(),
              indexFile: defaultIndexFile(),
              cifrado,
            });
            let entries = await index.entries();
            // Filtrar por el RFC activo (emisor o receptor): sin él, el listado
            // mezclaría los CFDI de TODOS los contribuyentes descargados en la
            // máquina (issue: el selector mostraba facturas del RFC equivocado).
            const activeRfc = (rfc ?? "").trim().toUpperCase();
            if (activeRfc) {
              entries = entries.filter(
                (e) => e.emisorRfc.toUpperCase() === activeRfc || e.receptorRfc.toUpperCase() === activeRfc,
              );
            }
            const results = searchEntries(entries, query, limit);
            send(200, { count: results.length, cfdis: results });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // CFDI detail local (S6): XML crudo del zip puntual (sin backend).
        if (req.method === "POST" && req.url === "/api/cfdi-detail") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const { uuid } = JSON.parse(await readBody(req)) as { uuid: string };
            if (!uuid) {
              send(400, { ok: false, error: "uuid es requerido" });
              return;
            }
            const index = new CfdiIndexStore({
              downloadsDir: defaultDownloadsDir(),
              indexFile: defaultIndexFile(),
              cifrado,
            });
            const entries = await index.entries();
            const entry = entries.find((e) => e.uuid === uuid);
            if (!entry) {
              send(404, { ok: false, error: `CFDI no encontrado: ${uuid}` });
              return;
            }
            const xml = await readCfdiXml(defaultDownloadsDir(), entry, cifrado);
            // Parsear el CFDI para exponer los campos/valores al detalle (no
            // solo XML crudo). Si el parseo falla, se devuelve el XML crudo y
            // el detalle degrada a texto.
            let data: unknown = null;
            try {
              data = parseCfdiXml(xml);
            } catch {
              data = null;
            }
            send(200, { entry, xml, data });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Notificaciones (S7): expiración e-firma/CSD + estado auto-descarga/sync.
        if (req.method === "GET" && req.url === "/api/notifications") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const result = await buildNotifications({
              store,
              autoDownload: readAutoDownloadSettings(),
              downloadsDir: defaultDownloadsDir(),
              downloadStatus: autoDownload?.getStatus() ?? null,
            });
            send(200, result);
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Auto-descarga (GET read / POST update). La orquestación
        // (run-now/status/set-frequency/set-enabled/get) vive UNA vez en
        // `autoDownloadAction()` — el endpoint es un adapter fino.
        if (req.url === "/api/auto-download" && (req.method === "GET" || req.method === "POST")) {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          if (req.method === "GET") {
            send(200, await autoDownloadAction(autoDownload, {}));
            return;
          }
          try {
            const body = JSON.parse(await readBody(req)) as {
              rfc?: string;
              enabled?: boolean;
              frequencyHours?: number;
              action?: string;
            };
            const result = await autoDownloadAction(autoDownload, {
              action:
                body.action === "run-now" || body.action === "status"
                  ? body.action
                  : undefined,
              rfc: body.rfc,
              enabled: body.enabled,
              frequencyHours: body.frequencyHours,
            });
            send(200, result);
          } catch (err) {
            send(400, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Facturas PPD emitidas (S7) — listado LOCAL para la UI de "registrar
        // pago": uuid, total, saldo insoluto y receptor. Sin backend (el store
        // de emitidos es la ventana corta local).
        if (req.method === "GET" && req.url === "/api/facturas-ppd") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          try {
            const emitidosStore = new FileEmitidosStore(undefined, cifrado);
            const facturas = await listFacturasPpd(emitidosStore);
            send(200, { facturas });
          } catch (err) {
            send(500, { ok: false, error: (err as Error).message });
          }
          return;
        }

        // Registrar pago (FEP #251 S7): emite el REC del pago de una factura
        // PPD. El MCP firma local (CSD), timbra vía backend, guarda local y
        // devuelve el UUID del REC. Loopback + session, igual que `/api/emitir`.
        if (req.method === "POST" && req.url === "/api/registrar-pago") {
          if (!session.idToken) {
            send(401, { ok: false, error: "inicia sesión primero (Google)" });
            return;
          }
          if (!emitirLimiter.allow()) {
            send(429, { ok: false, error: "rate_limit_exceeded" });
            return;
          }
          try {
            const raw = JSON.parse(await readBody(req)) as Record<string, unknown>;
            const emitidosStore = new FileEmitidosStore(undefined, cifrado);

            const facturaUuid =
              typeof raw.facturaUuid === "string" ? raw.facturaUuid.trim() : "";
            const factura = facturaUuid
              ? await findFacturaPpd(emitidosStore, facturaUuid)
              : null;
            if (!factura) {
              send(404, { ok: false, error: "factura PPD no encontrada" });
              return;
            }

            // Saldo insoluto actual (total − Σ RECs previos) para el rechazo de
            // sobrepago ANTES de gastar un folio del PAC.
            const previos = await makePagosPrevios(emitidosStore)(facturaUuid);
            const saldo =
              Math.round(
                (factura.total - previos.reduce((s, m) => s + m, 0)) * 100,
              ) / 100;

            const parsed = validarPagoRequest(raw, saldo);
            if (!parsed.ok) {
              send(400, { ok: false, error: parsed.error });
              return;
            }
            const pago = parsed.value;

            // Normaliza fecha "YYYY-MM-DD" (del input date) a la precisión de
            // segundos que exige el SAT para FechaPago.
            const fechaPago = /^\d{4}-\d{2}-\d{2}$/.test(pago.fechaPago)
              ? `${pago.fechaPago}T00:00:00`
              : pago.fechaPago;

            const fielProvider = new KeychainFielProvider(store, keychain);
            const idempotencyKey =
              `pago:${pago.facturaUuid}:${fechaPago}:${pago.formaDePagoP}:` +
              pago.monto.toFixed(2);

            // Razón social exacta del emisor (perfil fiscal) — best-effort.
            const emisorNombre = await fetchRazonSocialEmisor(
              factura.emisorRfc,
              () => session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
            );

            const result = await registrarPago(
              {
                emisorRfc: factura.emisorRfc,
                emisorRegimenFiscal: factura.emisorRegimenFiscal,
                ...(emisorNombre ? { emisorNombre } : {}),
                facturaPpdUuid: pago.facturaUuid,
                pago: {
                  fechaPago,
                  formaDePagoP: pago.formaDePagoP,
                  monedaP: "MXN",
                  monto: pago.monto,
                },
                exportacion: factura.exportacion ?? "01",
                lugarExpedicion: factura.lugarExpedicion ?? "",
                idempotencyKey,
              },
              {
                loadFiel: (rfc, tipo) => fielProvider.load(rfc, tipo),
                loadFacturaPpd: makeLoadFacturaPpd(emitidosStore),
                pagosPrevios: makePagosPrevios(emitidosStore),
                stamp: makeStampViaBackend({
                  baseUrl: API_BASE_URL,
                  taxpayerRfc: factura.emisorRfc,
                  getAuthToken: async () =>
                    session.getFreshIdToken(FIREBASE_WEB_CONFIG.apiKey),
                }),
                emitidosStore,
                idempotency: new FileIdempotencyStore(),
                nextFolio: (rfc) => folioStore.nextFolio(rfc),
              },
            );

            send(200, {
              ok: true,
              uuid: result.uuid,
              idempotentReplay: result.idempotentReplay,
            });
          } catch (err) {
            if (err instanceof SobrepagoError) {
              send(400, { ok: false, error: err.message });
            } else {
              send(400, { ok: false, error: (err as Error).message });
            }
          }
          return;
        }

        send(404, { ok: false, error: "not found" });
      },
    );

    server.listen(port ?? readWebappPort(), "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolve({ server, url: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}
