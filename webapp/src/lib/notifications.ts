/**
 * Notificaciones de la webapp (S7) — lee `/api/notifications` del MCP.
 *
 * El MCP devuelve: credenciales (e-firma/CSD con `validTo`, `expired`,
 * `expiringSoon`), estado de auto-descarga y última sincronización. La webapp
 * solo presenta; no deriva nada.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";
import type { DownloadStatus } from "./autoDownload";

export interface CredentialNotification {
  rfc: string;
  tipo: "fiel" | "csd";
  validTo: string | null;
  expired: boolean;
  expiringSoon: boolean;
}

export interface NotificationsResult {
  credenciales: CredentialNotification[];
  autoDownload: { frequencyHours: number; enabledRfcs: string[] };
  lastSyncAt: string | null;
  /** Estado/historial de descargas (issue #257). Null si no hay controlador. */
  downloadStatus: DownloadStatus | null;
}

export interface NotificationsState {
  data: NotificationsResult | null;
  loading: boolean;
  error: string | null;
}

export function useNotifications(): NotificationsState {
  const [state, setState] = useState<NotificationsState>({
    data: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/notifications");
        if (!res.ok) throw new Error(`notifications falló: ${res.status}`);
        const data = (await res.json()) as NotificationsResult;
        if (!cancelled) setState({ data, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ data: null, loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
