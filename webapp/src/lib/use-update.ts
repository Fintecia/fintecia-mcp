import { useEffect, useState } from 'react';

/**
 * Aviso de actualización del binario (usuario directo, sin agente).
 *
 * Consulta el endpoint local `/api/version` (el MCP compara su versión contra
 * la última release de GitHub). Si hay una más nueva, devuelve `{ installed,
 * latest }` para que la UI muestre un banner — el aviso de stderr no lo ve
 * quien abre el ejecutable por doble clic.
 */

export interface UpdateNotice {
  installed: string;
  latest: string;
}

/** Compara `a < b` en semver (solo MAJOR.MINOR.PATCH). */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = (a || '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = (b || '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pb[i] ?? 0) > (pa[i] ?? 0)) return true;
    if ((pb[i] ?? 0) < (pa[i] ?? 0)) return false;
  }
  return false;
}

export function useUpdateNotice(): UpdateNotice | null {
  const [notice, setNotice] = useState<UpdateNotice | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/version', { method: 'POST' });
        if (!res.ok) return;
        const data = (await res.json()) as { installed?: string; latest?: string | null };
        if (cancelled) return;
        if (data.latest && data.installed && isNewerVersion(data.installed, data.latest)) {
          setNotice({ installed: data.installed, latest: data.latest });
        }
      } catch {
        // best-effort: sin aviso si no se puede chequear
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return notice;
}
