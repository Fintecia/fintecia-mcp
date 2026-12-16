/**
 * RFC activo del taxpayer — persistido en localStorage y compartido por todas
 * las pantallas. El dashboard lo escribe al seleccionar; las pantallas lo leen
 * como fallback cuando navegan por el rail (que no pasa `?rfc=`), evitando el
 * `taxpayerRfc` vacío que el backend rechaza con 400.
 */

const STORAGE_KEY = 'fintecia:activeTaxpayerRfc';

export function readStoredRfc(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

export function writeStoredRfc(rfc: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, rfc);
  } catch {
    // almacenamiento no disponible
  }
}

/** Limpia el RFC persistido (cuando no hay taxpayer vinculado, no dejar stale). */
export function clearStoredRfc(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch {
    // almacenamiento no disponible
  }
}

/**
 * Resuelve el RFC activo: el `?rfc=` del param si viene, si no el guardado en
 * localStorage (p.ej. navegación por el rail, que no pasa el param).
 */
export function resolveActiveRfc(paramRfc: string | null | undefined): string {
  const fromParam = (paramRfc ?? '').trim().toUpperCase();
  if (fromParam) return fromParam;
  const stored = readStoredRfc();
  return stored ? stored.toUpperCase() : '';
}
