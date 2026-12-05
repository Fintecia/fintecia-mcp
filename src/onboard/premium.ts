/**
 * Lógica pura de la ruta `/api/premium-unlock` (FEP #204, T7/S6).
 *
 * Extraída del closure de `startOnboardServer` para que sea testeable bajo
 * Jest (el módulo `onboard/server.ts` importa nodecfdi ESM, que rompe Jest).
 * Todo el I/O entra por inyección (`PremiumUnlockDeps`); acá no hay `fetch`,
 * `session`, `keychain` ni nodecfdi. El RFC se normaliza/valida en puro; la
 * firma es una dependencia inyectada (el server pasa `signNonce`).
 */

import type { FielMaterial } from "../sat/fielProvider.js";

/** Resultado de pedir un nonce al backend (`efirma-reto`). */
export interface GetNonceResult {
  ok: boolean;
  status: number;
  nonce?: string;
}

/** Resultado del verify en el backend (`efirma-verificar`). */
export interface VerifyResult {
  status: number;
  body: unknown;
}

/** Dependencias inyectadas de `premiumUnlock` (I/O fuera del módulo puro). */
export interface PremiumUnlockDeps {
  /** Pide un nonce al backend. `ok:false` significa que el reto falló. */
  getNonce: () => Promise<GetNonceResult>;
  /** Carga la e-firma (FIEL) local, o `null` si no hay guardada. */
  loadFiel: (rfc: string) => Promise<FielMaterial | null>;
  /** Firma el nonce con la `.key` local (RSA-SHA256 → base64). */
  sign: (nonce: string, material: FielMaterial) => string;
  /** Verifica en el backend (el RFC sale del `.cer`, no del body). */
  verify: (input: {
    nonce: string;
    firmaBase64: string;
    cerBase64: string;
  }) => Promise<VerifyResult>;
}

/** Resultado HTTP de la orquestación. */
export interface PremiumUnlockResult {
  status: number;
  body: unknown;
}

const RFC_RE = /^[A-ZÑ&0-9]{12,13}$/;

/**
 * Valida y normaliza el RFC del body. Lanza `Error("invalid rfc")` si no es
 * un RFC de 12 (PM) o 13 (PF) caracteres alfanuméricos.
 */
export function parsePremiumRfc(body: unknown): string {
  const b = (body ?? {}) as { rfc?: unknown };
  const rfc = typeof b.rfc === "string" ? b.rfc.trim().toUpperCase() : "";
  if (!RFC_RE.test(rfc)) {
    throw new Error("invalid rfc");
  }
  return rfc;
}

/**
 * Orquesta el desbloqueo de premium: nonce → carga FIEL → firma → verify.
 * Devuelve el `{ status, body }` exacto para enviar al cliente. Nunca lanza
 * por datos inválidos (los mapea a un status); solo puede lanzar si una
 * dependencia de I/O falla (el server lo mapea a 500).
 */
export async function premiumUnlock(
  rfc: string,
  deps: PremiumUnlockDeps,
): Promise<PremiumUnlockResult> {
  const reto = await deps.getNonce();
  if (!reto.ok) {
    return { status: reto.status, body: { ok: false, error: "reto failed" } };
  }
  const nonce = reto.nonce as string;

  const material = await deps.loadFiel(rfc);
  if (!material) {
    return {
      status: 404,
      body: { ok: false, error: `No hay e-firma guardada para el RFC ${rfc}` },
    };
  }

  const firmaBase64 = deps.sign(nonce, material);
  return deps.verify({ nonce, firmaBase64, cerBase64: material.cer });
}
