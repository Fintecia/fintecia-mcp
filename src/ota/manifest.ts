/**
 * Manifest de la webapp OTA (Fase 2): versión + sha256 + url de un solo tarball.
 * El manifest se publica en el site `fintecia-webapp` y el cliente del MCP lo usa
 * para decidir si actualiza (S1, S2).
 */

export interface WebappManifest {
  version: string;
  sha256: string;
  url: string;
}

const FETCH_TIMEOUT_MS = 5000;

/** URL por defecto del manifest (site `fintecia-webapp`, configurable). */
export function manifestUrl(): string {
  return (
    process.env.FINTECIA_OTA_MANIFEST_URL ??
    "https://fintecia-webapp.web.app/webapp-manifest.json"
  );
}

/**
 * Descarga y valida el manifest. Devuelve null si no se pudo obtener o el
 * shape no es el esperado (best-effort, nunca tira). El fetch es inyectable
 * para tests (sin red).
 */
export async function fetchWebappManifest(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<WebappManifest | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<WebappManifest>;
    if (
      typeof data.version !== "string" ||
      typeof data.sha256 !== "string" ||
      typeof data.url !== "string"
    ) {
      return null;
    }
    return { version: data.version, sha256: data.sha256, url: data.url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
