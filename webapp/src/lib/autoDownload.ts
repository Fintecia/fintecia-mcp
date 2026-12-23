/**
 * Auto-descarga (S7 + issue #257) — lee/escribe la config y el estado vía el
 * MCP (`/api/auto-download`).
 *
 * La config es POR RFC (qué contribuyentes tienen la descarga activa) + una
 * frecuencia global. El MCP persiste en `~/.fintecia/config.json` y re-aplica
 * el loop (stop → start) al cambiar. Además del toggle/frecuencia, expone el
 * estado de la descarga (idle/running + historial) y un "Descargar ahora" que
 * dispara una corrida inmediata y pollea hasta que termina para notificar
 * "Se descargaron N facturas".
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchApi } from "./api";

export interface AutoDownloadSettings {
  frequencyHours: number;
  enabledRfcs: string[];
}

export type DownloadRunStatus = "running" | "completed" | "failed";

export interface DownloadRunRecord {
  jobId: string;
  status: DownloadRunStatus;
  phase: string | null;
  rfc: string;
  startedAt: string;
  finishedAt: string | null;
  itemCount: number;
  error: string | null;
  /** Clave del request (rfc + periodo): identifica las facturas de esta corrida. */
  requestKey: string;
}

export interface DownloadStatus {
  state: "idle" | "running";
  runningPhase: string | null;
  lastRun: DownloadRunRecord | null;
  history: DownloadRunRecord[];
}

/** Notificación in-app de una corrida que acaba de terminar (issue #257). */
export interface DownloadNotice {
  status: DownloadRunStatus;
  itemCount: number;
  rfc: string;
  /** Clave del request de la corrida terminada, para el link "nuevas" (#261). */
  requestKey: string;
}

export interface AutoDownloadState {
  settings: AutoDownloadSettings;
  status: DownloadStatus | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** `runNow` en curso (feedback del botón + polling). */
  running: boolean;
  /** Última corrida que terminó desde el último "Descargar ahora". */
  notice: DownloadNotice | null;
  saveEnabled: (rfc: string, enabled: boolean) => Promise<void>;
  saveFrequency: (hours: number) => Promise<void>;
  runNow: (rfc?: string) => Promise<void>;
  refresh: () => Promise<DownloadStatus | null>;
  dismissNotice: () => void;
}

const POLL_MS = 3000;

export function useAutoDownload(): AutoDownloadState {
  const [settings, setSettings] = useState<AutoDownloadSettings>({
    frequencyHours: 24,
    enabledRfcs: [],
  });
  const [status, setStatus] = useState<DownloadStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<DownloadNotice | null>(null);

  const cancelled = useRef(false);
  // jobId de la última corrida terminada observada. Se usa para distinguir una
  // corrida NUEVA (que acaba de terminar) de una corrida vieja ya notificada.
  const lastRunJobId = useRef<string | null>(null);
  const startJobId = useRef<string | null>(null);

  const applyStatus = useCallback((st: DownloadStatus | null): void => {
    setStatus(st);
    lastRunJobId.current = st?.lastRun?.jobId ?? null;
  }, []);

  const refresh = useCallback(async (): Promise<DownloadStatus | null> => {
    try {
      const res = await fetchApi("/api/auto-download");
      if (!res.ok) throw new Error(`auto-download falló: ${res.status}`);
      const data = (await res.json()) as {
        autoDownload?: AutoDownloadSettings;
        status?: DownloadStatus | null;
      };
      if (cancelled.current) return data.status ?? null;
      if (data.autoDownload) setSettings(data.autoDownload);
      applyStatus(data.status ?? null);
      setError(null);
      return data.status ?? null;
    } catch (err) {
      if (!cancelled.current) setError(String(err));
      return null;
    } finally {
      if (!cancelled.current) setLoading(false);
    }
  }, [applyStatus]);

  // Carga inicial (una vez). El setState ocurre tras el fetch (async).
  useEffect(() => {
    cancelled.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    return () => {
      cancelled.current = true;
    };
  }, [refresh]);

  // Polling de una corrida en curso (issue #257): refresca el estado cada
  // POLL_MS y, al pasar a idle, notifica la corrida terminada.
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => {
      void (async () => {
        const st = await refresh();
        if (cancelled.current) return;
        if (st?.state === "running") return;
        clearInterval(interval);
        if (st?.lastRun && st.lastRun.jobId !== startJobId.current) {
          setNotice({
            status: st.lastRun.status,
            itemCount: st.lastRun.itemCount,
            rfc: st.lastRun.rfc,
            requestKey: st.lastRun.requestKey,
          });
        }
        setRunning(false);
      })();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [running, refresh]);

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
      const data = (await res.json()) as {
        autoDownload?: AutoDownloadSettings;
        status?: DownloadStatus | null;
      };
      if (cancelled.current) return;
      if (data.autoDownload) setSettings(data.autoDownload);
      if (data.status) applyStatus(data.status);
    } catch (err) {
      if (!cancelled.current) setError(String(err));
    } finally {
      if (!cancelled.current) setSaving(false);
    }
  };

  const saveEnabled = (rfc: string, enabled: boolean): Promise<void> =>
    update({ rfc, enabled });

  const saveFrequency = (hours: number): Promise<void> =>
    update({ frequencyHours: hours });

  const runNow = async (rfc?: string): Promise<void> => {
    setError(null);
    setNotice(null);
    // Snapshot de la última corrida: solo se notifica si termina una NUEVA.
    startJobId.current = lastRunJobId.current;
    try {
      const res = await fetchApi("/api/auto-download", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run-now", ...(rfc ? { rfc } : {}) }),
      });
      if (!res.ok) throw new Error("no se pudo iniciar la descarga");
      const data = (await res.json()) as {
        ok?: boolean;
        status?: DownloadStatus | null;
      };
      if (cancelled.current) return;
      applyStatus(data.status ?? null);
      setRunning(true);
    } catch (err) {
      if (!cancelled.current) {
        setError(String(err));
        setRunning(false);
      }
    }
  };

  const dismissNotice = (): void => setNotice(null);

  return {
    settings,
    status,
    loading,
    saving,
    error,
    running,
    notice,
    saveEnabled,
    saveFrequency,
    runNow,
    refresh,
    dismissNotice,
  };
}
