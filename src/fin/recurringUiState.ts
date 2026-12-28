/**
 * recurringUiState.ts — FEP #268 T3: derivación del estado de UI unificado
 * (S3): Activa · Pendiente de aprobación · Vencida · Pausada.
 *
 * `due`/`emitted` son estados internos del backend y NUNCA se muestran; la UI
 * deriva su vocabulario propio desde la config + `nextDueDate` + el buffer de
 * emisión (S13): una `due` es emitible hasta el fin del mes de su vencimiento.
 * Puro y sin I/O.
 */

export type RecurringUiState = "activa" | "pendiente" | "vencida" | "pausada";

/** Shape mínimo de una recurrente que la UI necesita para derivar el estado. */
export interface RecurringForUi {
  paused: boolean;
  estado: "due" | "emitted";
  nextDueDate?: string;
}

function toDayNumber(d: Date): number {
  return d.getUTCFullYear() * 10000 + d.getUTCMonth() * 100 + d.getUTCDate();
}

/** Último día del mes de `ymd` (`YYYY-MM-DD`) como Date (UTC). */
export function endOfMonth(ymd: string): Date {
  const [y, m] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0));
}

/**
 * Deriva el estado de UI:
 *   - pausada: `paused` (advisory; pausar no exime de expedir, S13).
 *   - vencida: `due` y fuera del buffer (hoy > fin del mes de vencimiento).
 *   - pendiente: `due` y dentro del buffer de emisión.
 *   - activa: resto (`emitted` o sin ciclo pendiente).
 */
export function deriveUiState(rec: RecurringForUi, now: Date): RecurringUiState {
  if (rec.paused) return "pausada";
  if (rec.estado === "due") {
    if (!rec.nextDueDate) return "pendiente";
    const dueEnd = toDayNumber(endOfMonth(rec.nextDueDate));
    if (toDayNumber(now) > dueEnd) return "vencida";
    return "pendiente";
  }
  return "activa";
}
