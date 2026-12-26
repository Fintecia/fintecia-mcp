/**
 * Resolución de la razón social del emisor desde el perfil fiscal (backend).
 *
 * La razón social EXACTA del contribuyente la captura el usuario en "Perfil
 * fiscal" (configuracion.tsx → `POST /api/v1/mcp/taxpayer/link`, campo
 * `razonSocial`). El CN del CSD no es confiable para el `Nombre` del CFDI: el
 * SAT/PAC valida el nombre contra su registro y el CN puede diferir (CFDI40139).
 *
 * El perfil se lee del backend (`/api/v1/mcp/profile`) con el shape:
 *   { uid, taxpayers: [{ rfc, nombre, razonSocial, regimenFiscal, ... }] }
 * y acá se resuelve el taxpayer por RFC (case-insensitive).
 */

export interface PerfilTaxpayer {
  rfc?: string | null;
  razonSocial?: string | null;
}

export interface PerfilPayload {
  taxpayers?: PerfilTaxpayer[];
}

/** Busca el taxpayer por RFC (case-insensitive) en el payload del perfil. */
export function findTaxpayer(profile: unknown, rfc: string): PerfilTaxpayer | null {
  const taxpayers = (profile as PerfilPayload | null)?.taxpayers;
  if (!Array.isArray(taxpayers)) return null;
  const target = (rfc ?? "").trim().toUpperCase();
  if (!target) return null;
  return (
    taxpayers.find((t) => (t.rfc ?? "").trim().toUpperCase() === target) ?? null
  );
}

/**
 * Razón social exacta del emisor (la capturada en "Perfil fiscal"), o `null`
 * si no hay perfil / taxpayer / razón social. `null` → el caller cae al CN.
 */
export function razonSocialFromProfile(profile: unknown, rfc: string): string | null {
  const rs = findTaxpayer(profile, rfc)?.razonSocial?.trim();
  return rs ? rs : null;
}

/**
 * Resuelve la razón social del emisor leyendo el perfil vía `readRaw` (el
 * caller inyecta su cliente HTTP: `ReadClient.readRaw` en el tool, `fetch` en
 * la webapp). Best-effort: cualquier fallo (sin red, sin auth, sin perfil)
 * devuelve `null` y el caller cae al CN — la emisión no debe abortar por esto.
 */
export async function resolverRazonSocial(
  readRaw: () => Promise<unknown>,
  rfc: string,
): Promise<string | null> {
  try {
    return razonSocialFromProfile(await readRaw(), rfc);
  } catch {
    return null;
  }
}
