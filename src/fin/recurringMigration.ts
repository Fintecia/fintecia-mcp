/**
 * recurringMigration.ts — FEP #268 T5: migración one-shot del `recurring.json`
 * local al backend (S6), idempotente.
 *
 * Los usuarios que ya confirmaron recurrentes en el store local (FEP #246/#251)
 * las suben UNA vez al backend (config por taxpayer, multi-máquina). La
 * idempotencia se garantiza con un marker local: si ya migró, no re-crea.
 */

import { buildCreateFromPrefill, frequencyFromIntervalDays } from "./recurringCreate.js";
import type { RecurringCreatePayload } from "./recurringCreate.js";
import type { RecurringState } from "./recurringStore.js";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

/** Ruta del marker de migración one-shot. */
export function migrationMarkerFile(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "recurring.migrated");
}

/** ¿Ya se migró? (existe el marker). */
export async function fileIsMigrated(marker = migrationMarkerFile()): Promise<boolean> {
  try {
    await access(marker);
    return true;
  } catch {
    return false;
  }
}

/** Marca la migración como hecha (archivo 0600). */
export async function fileMarkMigrated(marker = migrationMarkerFile()): Promise<void> {
  await mkdir(path.dirname(marker), { recursive: true, mode: 0o700 });
  await writeFile(marker, new Date().toISOString(), { mode: 0o600 });
}

/** Deriva el día del mes desde `lastDate` (`YYYY-MM-DD`), default 15. */
function dayOfMonthFrom(lastDate: string | undefined): number {
  if (!lastDate) return 15;
  const day = Number(lastDate.slice(8, 10));
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 15;
}

/**
 * Mapea el estado local confirmado a payloads de `create` del backend. Los
 * records sin prefill migran con concepto vacío (el usuario lo completa en UI).
 */
export function buildMigratePayloads(state: RecurringState): RecurringCreatePayload[] {
  return state.confirmed.map((rec) => {
    const schedule = {
      frequency: frequencyFromIntervalDays(rec.intervalDays),
      dayOfMonth: dayOfMonthFrom(rec.lastDate),
      autoEmit: rec.autoEmit === true,
    };
    if (rec.prefill) {
      return buildCreateFromPrefill(rec.prefill, rec.receptorRfc, rec.averageAmount, schedule);
    }
    return {
      receptorRfc: rec.receptorRfc,
      receptorNombre: "",
      monto: rec.averageAmount,
      concepto: "",
      ...schedule,
    };
  });
}

export interface MigrateRecurringDeps {
  loadState: () => Promise<RecurringState>;
  /** Crea UNA recurrente en el backend (vía recurringClient.create). */
  create: (payload: RecurringCreatePayload) => Promise<unknown>;
  /** ¿Ya migró? (marker local). */
  isMigrated: () => Promise<boolean>;
  /** Marca la migración como hecha. */
  markMigrated: () => Promise<void>;
}

/** Migra el store local al backend (una vez). Devuelve cuántas creó. */
export async function migrateRecurring(deps: MigrateRecurringDeps): Promise<number> {
  if (await deps.isMigrated()) return 0;
  const state = await deps.loadState();
  const payloads = buildMigratePayloads(state);
  for (const payload of payloads) {
    await deps.create(payload);
  }
  await deps.markMigrated();
  return payloads.length;
}
