/**
 * Handlers de ruta del onboard server (FEP #204, T7/T8) — capa HTTP pura.
 *
 * Extraídos del closure de `startOnboardServer` para que el contrato HTTP de
 * las rutas nuevas sea testeable bajo Jest (ese módulo importa nodecfdi ESM,
 * que rompe Jest). Toda la I/O entra por inyección (`fetch`, `session`,
 * `limiter`, `signNonce`, `loadFiel`); acá no hay nodecfdi ni Firestore.
 *
 * Contrato de estado HTTP:
 *   - sin sesión → 401
 *   - rate limit agotado → 429
 *   - body malformado / RFC inválido → 400
 *   - e-firma local ausente → 404 (premium)
 *   - fallo de I/O (fetch/parse del backend) → 500 opaco
 *   - resto → passthrough del status/body del backend
 */

import { parsePremiumRfc } from "./premium.js";
import {
  RecurringInvalidAmountError,
  RecurringNotFoundError,
  type RecurringActionInput,
} from "../fin/recurringAction.js";
import type { RecurringState } from "../fin/recurringStore.js";
import { ErrorCampo } from "../sat/csd-solicitud/generar.js";
import { SinEfirmaError } from "../sat/csd-solicitud/solicitud.js";

/** Resultado HTTP uniforme de un handler. */
export interface RouteResult {
  status: number;
  body: unknown;
}

/** Dependencias inyectadas de `premiumUnlockRoute`. */
export interface PremiumRouteDeps {
  idToken: string | null;
  limiterAllow: () => boolean;
  readBody: () => Promise<string>;
  /** Orquesta nonce → firma → verify (inyectado; el server lo arma con fetch). */
  unlock: (rfc: string) => Promise<RouteResult>;
}

/** Dependencias inyectadas de `remindersRoute`. */
export interface RemindersRouteDeps {
  idToken: string | null;
  limiterAllow: () => boolean;
  readBody: () => Promise<string>;
  /** Reenvía el body crudo al backend (inyectado). */
  forward: (idToken: string, rawBody: string) => Promise<RouteResult>;
}

/**
 * Ruta `/api/premium-unlock`: gate de sesión + rate limit + validación de RFC,
 * luego delega la orquestación. Un fallo de I/O (lanzado por `unlock`) mapea a
 * 500 opaco; un body/RFC inválido mapea a 400.
 */
export async function premiumUnlockRoute(deps: PremiumRouteDeps): Promise<RouteResult> {
  if (!deps.idToken) {
    return { status: 401, body: { ok: false, error: "inicia sesión primero (Google)" } };
  }
  if (!deps.limiterAllow()) {
    return { status: 429, body: { ok: false, error: "rate_limit_exceeded" } };
  }

  let rfc: string;
  try {
    rfc = parsePremiumRfc(JSON.parse(await deps.readBody()));
  } catch {
    return { status: 400, body: { ok: false, error: "invalid rfc" } };
  }

  try {
    return await deps.unlock(rfc);
  } catch {
    return { status: 500, body: { ok: false, error: "premium unlock failed" } };
  }
}

/**
 * Ruta `/api/reminders`: gate de sesión + rate limit + reenvío. Un fallo de I/O
 * (lanzado por `forward`) mapea a 500 opaco.
 */
export async function remindersRoute(deps: RemindersRouteDeps): Promise<RouteResult> {
  if (!deps.idToken) {
    return { status: 401, body: { ok: false, error: "inicia sesión primero (Google)" } };
  }
  if (!deps.limiterAllow()) {
    return { status: 429, body: { ok: false, error: "rate_limit_exceeded" } };
  }
  try {
    const raw = await deps.readBody();
    return await deps.forward(deps.idToken, raw);
  } catch {
    return { status: 500, body: { ok: false, error: "reminders proxy failed" } };
  }
}

/** Dependencias inyectadas de `recurringActionRoute`. */
export interface RecurringActionRouteDeps {
  readBody: () => Promise<string>;
  /** Ejecuta la acción recurrente (el server lo arma con `recurring`). */
  run: (input: RecurringActionInput & { action?: string }) => Promise<RecurringState>;
}

const RECURRING_ACTIONS = ["confirm", "ignore", "toggle-autoEmit", "edit"];

/**
 * Ruta `/api/recurring-action`: valida la acción (400 si no es conocida),
 * delega la orquestación en `run` y mapea `RecurringNotFoundError` a 404,
 * `RecurringInvalidAmountError` a 400 y el resto a 500 opaco.
 */
export async function recurringActionRoute(
  deps: RecurringActionRouteDeps,
): Promise<RouteResult> {
  let body: RecurringActionInput & { action?: string };
  try {
    body = JSON.parse(await deps.readBody()) as RecurringActionInput & { action?: string };
  } catch {
    return { status: 400, body: { ok: false, error: "invalid body" } };
  }

  const action = body.action;
  if (!action || !RECURRING_ACTIONS.includes(action)) {
    return { status: 400, body: { ok: false, error: "invalid action" } };
  }

  try {
    const state = await deps.run(body);
    return action === "ignore"
      ? { status: 200, body: { ok: true, ignored: state.ignored } }
      : { status: 200, body: { ok: true, confirmed: state.confirmed } };
  } catch (err) {
    if (err instanceof RecurringNotFoundError) {
      return { status: 404, body: { ok: false, error: err.message } };
    }
    if (err instanceof RecurringInvalidAmountError) {
      return { status: 400, body: { ok: false, error: err.message } };
    }
    return { status: 500, body: { ok: false, error: (err as Error).message } };
  }
}

/** Dependencias inyectadas de `csdSolicitudRoute`. */
export interface CsdSolicitudRouteDeps {
  readBody: () => Promise<string>;
  /** Genera el CSD, guarda la .key pendiente y devuelve el .sdg (el server lo arma). */
  generar: (
    rfc: string,
    sucursal: string,
    contrasena: string,
  ) => Promise<{ sdgBase64: string; nombreSdg: string; keyGuardada: boolean }>;
}

/**
 * Ruta `POST /csd-solicitud`: genera la solicitud de CSD (.sdg) desde la e-firma
 * local. Valida el body (400), mapea e-firma ausente a 404, errores de campo a
 * 400 y el resto a 500 opaco. Devuelve el .sdg en base64 (la .key se guardó local).
 */
export async function csdSolicitudRoute(deps: CsdSolicitudRouteDeps): Promise<RouteResult> {
  let body: { rfc?: unknown; sucursal?: unknown; contrasena?: unknown };
  try {
    body = JSON.parse(await deps.readBody()) as typeof body;
  } catch {
    return { status: 400, body: { ok: false, error: "invalid body" } };
  }

  const rfc = typeof body.rfc === "string" ? body.rfc.trim().toUpperCase() : "";
  const sucursal = typeof body.sucursal === "string" ? body.sucursal.trim() : "";
  const contrasena = typeof body.contrasena === "string" ? body.contrasena : "";
  if (!rfc || !sucursal || !contrasena) {
    return { status: 400, body: { ok: false, error: "faltan rfc, sucursal o contrasena" } };
  }

  try {
    const result = await deps.generar(rfc, sucursal, contrasena);
    return { status: 200, body: { ok: true, ...result } };
  } catch (err) {
    if (err instanceof SinEfirmaError) {
      return { status: 404, body: { ok: false, error: err.message } };
    }
    if (err instanceof ErrorCampo) {
      return { status: 400, body: { ok: false, error: err.message } };
    }
    return { status: 500, body: { ok: false, error: "no se pudo generar la solicitud de CSD" } };
  }
}
