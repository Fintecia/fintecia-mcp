/**
 * Acciones locales del store de facturas recurrentes (FEP #246 + #251 T3).
 *
 * UN solo punto para confirm/ignore/toggle-autoEmit/edit, compartido por el
 * tool `fintecia_facturas_recurrentes` (agente) y el endpoint
 * `/api/recurring-action` (webapp). Antes el `confirm`/`ignore` estaba
 * DUPLICADO en ambos entry points y derivó: el tool no tenía `toggle-autoEmit`
 * ni `edit`. Acá vive UNA vez; los entry points son adapters finos.
 */

import type {
  RecurringStore,
  RecurringInvoicePrefill,
  RecurringState,
} from "./recurringStore.js";

export type RecurringAction =
  | "confirm"
  | "ignore"
  | "toggle-autoEmit"
  | "edit";

export interface RecurringActionInput {
  action: RecurringAction;
  receptorRfc?: string;
  emisorRfc?: string;
  intervalDays?: number;
  averageAmount?: number;
  lastDate?: string;
  prefill?: RecurringInvoicePrefill;
  autoEmit?: boolean;
}

/** Error tipado para "edit" de una factura no confirmada (el caller mapea a 404). */
export class RecurringNotFoundError extends Error {
  constructor() {
    super("factura no confirmada");
    this.name = "RecurringNotFoundError";
  }
}

/** Error tipado para "edit" con un monto no numérico (el caller mapea a 400). */
export class RecurringInvalidAmountError extends Error {
  constructor(value: unknown) {
    super(`averageAmount inválido para edit: ${String(value)}`);
    this.name = "RecurringInvalidAmountError";
  }
}

export async function recurringAction(
  store: RecurringStore,
  input: RecurringActionInput,
): Promise<RecurringState> {
  const receptorRfc = (input.receptorRfc ?? "").toUpperCase();

  switch (input.action) {
    case "confirm":
      return store.confirm({
        receptorRfc,
        emisorRfc: (input.emisorRfc ?? "").toUpperCase(),
        intervalDays: Number(input.intervalDays ?? 0),
        averageAmount: Number(input.averageAmount ?? 0),
        lastDate: String(input.lastDate ?? ""),
        confirmedAt: new Date().toISOString(),
        prefill: input.prefill,
        autoEmit: input.autoEmit === true,
      });

    case "ignore":
      return store.ignore(receptorRfc);

    case "toggle-autoEmit":
      return store.setAutoEmit(receptorRfc, input.autoEmit === true);

    case "edit": {
      const state = await store.load();
      const existing = state.confirmed.find((c) => c.receptorRfc === receptorRfc);
      if (!existing) {
        throw new RecurringNotFoundError();
      }
      // Sin monto → conservar el existente (no-op sobre el promedio).
      if (input.averageAmount === undefined) {
        return store.confirm({ ...existing });
      }
      // Monto provisto pero no numérico → rechazar con error claro, NO
      // "éxito silencioso" (antes Number.isFinite lo ignoraba y reportaba ok).
      const amount = Number(input.averageAmount);
      if (!Number.isFinite(amount)) {
        throw new RecurringInvalidAmountError(input.averageAmount);
      }
      return store.confirm({ ...existing, averageAmount: amount });
    }

    // Sin default, una acción desconocida devolvía `undefined` en runtime y el
    // caller (tool) rompía con TypeError al leer `state.confirmed`. Fallar con
    // un error tipado es el contrato: los callers validan ANTES de llamar.
    default:
      throw new Error(`acción recurrente no soportada: ${String(input.action)}`);
  }
}
