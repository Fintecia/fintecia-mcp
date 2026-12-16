/**
 * Auto-descarga (S7) — lee/escribe la config vía el MCP (`/api/auto-download`).
 *
 * La config es POR RFC (qué contribuyentes tienen la descarga activa) + una
 * frecuencia global. El MCP persiste en `~/.fintecia/config.json` y re-aplica el
 * loop (stop → start) al cambiar. La webapp solo lee y guarda; no deriva nada.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";

export interface AutoDownloadSettings {
  frequencyHours: number;
  enabledRfcs: string[];
}

export interface AutoDownloadState {
  settings: AutoDownloadSettings;
  loading: boolean;
  saving: boolean;
  error: string | null;
  saveEnabled: (rfc: string, enabled: boolean) => Promise<void>;
  saveFrequency: (hours: number) => Promise<void>;
}

export function useAutoDownload(): AutoDownloadState {
  const [settings, setSettings] = useState<AutoDownloadSettings>({
    frequencyHours: 24,
    enabledRfcs: [],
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
        const data = (await res.json()) as { autoDownload?: AutoDownloadSettings };
        if (!cancelled && data.autoDownload) setSettings(data.autoDownload);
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

  const update = async (body: Record<string, unknown>): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetchApi("/api/auto-download", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("no se pudo guardar");
      const data = (await res.json()) as { autoDownload?: AutoDownloadSettings };
      if (data.autoDownload) setSettings(data.autoDownload);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const saveEnabled = (rfc: string, enabled: boolean): Promise<void> =>
    update({ rfc, enabled });

  const saveFrequency = (hours: number): Promise<void> =>
    update({ frequencyHours: hours });

  return { settings, loading, saving, error, saveEnabled, saveFrequency };
}
