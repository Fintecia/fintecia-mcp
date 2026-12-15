/**
 * Auto-descarga (S7) — lee/escribe la config vía el MCP (`/api/auto-download`).
 *
 * El MCP persiste la config en `~/.fintecia/config.json` y re-aplica el loop
 * (stop → start) al cambiar. La webapp solo lee y guarda; no deriva nada.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";

export interface AutoDownloadConfig {
  enabled: boolean;
  frequencyHours: number;
}

export interface AutoDownloadState {
  config: AutoDownloadConfig;
  loading: boolean;
  saving: boolean;
  error: string | null;
  save: (next: Partial<AutoDownloadConfig>) => Promise<void>;
}

export function useAutoDownload(): AutoDownloadState {
  const [config, setConfig] = useState<AutoDownloadConfig>({
    enabled: false,
    frequencyHours: 24,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/auto-download");
        if (!res.ok) throw new Error(`auto-download falló: ${res.status}`);
        const data = (await res.json()) as { autoDownload?: AutoDownloadConfig };
        if (!cancelled && data.autoDownload) setConfig(data.autoDownload);
      } catch (err) {
        if (!cancelled) setError(String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (next: Partial<AutoDownloadConfig>): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetchApi("/api/auto-download", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoDownload: { ...config, ...next } }),
      });
      if (!res.ok) throw new Error("no se pudo guardar");
      const data = (await res.json()) as { autoDownload?: AutoDownloadConfig };
      if (data.autoDownload) setConfig(data.autoDownload);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return { config, loading, error, save, saving };
}
