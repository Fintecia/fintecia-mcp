/**
 * Detección de entorno (local vs prod) en runtime, por hostname.
 *
 * El MISMIO build se usa en prod (`app.fintecia.com.mx`) y en local (el MCP
 * sirve la webapp en el loopback). Detectar por hostname en runtime — no por env
 * de build — evita tener que rebuildear al cambiar de ambiente.
 */

/** ¿Corre en el loopback local del MCP? (127.0.0.1 / localhost / ::1) */
export function isLocalOrigin(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}
