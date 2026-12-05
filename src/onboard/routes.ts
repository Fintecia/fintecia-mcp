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
