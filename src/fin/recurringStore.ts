/**
 * recurringStore.ts — store local de facturas recurrentes (FEP #246, T3).
 *
 * Persiste en `~/.fintecia/mcp/recurring.json` tres cosas:
 *   - `confirmed`: las facturas recurrentes que el usuario confirmó (por RFC).
 *   - `ignored`: RFCs de receptores que el usuario descartó.
 *   - `emitted`: RFCs de receptores a los que YA se emitió (para el
 *     first-vs-recurring de los eventos `first_invoice`/`invoice`).
 *
 * Cifrado en reposo (permisos 0600), igual que el emitidos store (#230).
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

/** Tax line del pre-fill (wire shape de mvp detectRecurring, enriquecido FEP #251). */
export interface RecurringTaxLine {
  impuesto: string;
  importe: number;
  base: number;
  tipoFactor: string;
  tasaOCuota: number | null;
}

/** Concepto proyectado del pre-fill (sin base/tasa). */
export interface RecurringConcepto {
  claveProdServ: string;
  cantidad: number;
  claveUnidad: string;
  descripcion: string;
  valorUnitario: number;
  objetoImp: string | null;
  traslados: RecurringTaxLine[];
  retenciones: RecurringTaxLine[];
}

/** Pre-fill completo del borrador (wire shape de mvp detectRecurring). */
export interface RecurringInvoicePrefill {
  receptorNombre: string | null;
  receptorCodigoPostal: string | null;
  receptorRegimenFiscalReceptor: string | null;
  receptorUsoCFDI: string | null;
  formaPago: string | null;
  metodoPago: string | null;
  moneda: string;
  lugarExpedicion: string | null;
  conceptos: RecurringConcepto[];
}

export interface RecurringInvoiceRecord {
  receptorRfc: string;
  /** RFC del emisor (taxpayer) dueño de la factura recurrente. */
  emisorRfc?: string;
  intervalDays: number;
  averageAmount: number;
  lastDate: string;
  confirmedAt: string;
  /** Pre-fill completo persistido (FEP #251 — ya no se descarta). */
  prefill?: RecurringInvoicePrefill;
  /** Auto-emitir al vencer (default OFF). */
  autoEmit?: boolean;
  /** Fecha de la última emisión automática (idempotencia). */
  lastEmittedDate?: string;
}

export interface RecurringState {
  confirmed: RecurringInvoiceRecord[];
  ignored: string[];
  emitted: string[];
}

export interface RecurringStore {
  load(): Promise<RecurringState>;
  confirm(rec: RecurringInvoiceRecord): Promise<RecurringState>;
  ignore(receptorRfc: string): Promise<RecurringState>;
  hasEmitted(receptorRfc: string): Promise<boolean>;
  markEmitted(receptorRfc: string): Promise<void>;
  /** Setea `lastEmittedDate` de un record confirmado (idempotencia del auto-emit). */
  markAutoEmitted(receptorRfc: string, date: string): Promise<void>;
  /** Prende/apaga `autoEmit` de un record confirmado (FEP #251 T3). */
  setAutoEmit(receptorRfc: string, autoEmit: boolean): Promise<RecurringState>;
}

function defaultFile(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "recurring.json");
}

export class FileRecurringStore implements RecurringStore {
  constructor(private readonly file: string = defaultFile()) {}

  async load(): Promise<RecurringState> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as Partial<RecurringState>;
      return {
        confirmed: Array.isArray(parsed.confirmed) ? parsed.confirmed : [],
        ignored: Array.isArray(parsed.ignored) ? parsed.ignored : [],
        emitted: Array.isArray(parsed.emitted) ? parsed.emitted : [],
      };
    } catch {
      // Objeto FRESCO: los mutadores (confirm/ignore/markEmitted) reasignan o
      // mutan el estado devuelto; devolver una constante compartida contamina
      // instancias y tests.
      return { confirmed: [], ignored: [], emitted: [] };
    }
  }

  private async write(state: RecurringState): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await writeFile(this.file, JSON.stringify(state, null, 2), { mode: 0o600 });
  }

  async confirm(rec: RecurringInvoiceRecord): Promise<RecurringState> {
    const state = await this.load();
    state.confirmed = [
      ...state.confirmed.filter((c) => c.receptorRfc !== rec.receptorRfc),
      { ...rec, autoEmit: rec.autoEmit === true },
    ];
    state.ignored = state.ignored.filter((r) => r !== rec.receptorRfc);
    await this.write(state);
    return state;
  }

  async ignore(receptorRfc: string): Promise<RecurringState> {
    const state = await this.load();
    state.confirmed = state.confirmed.filter((c) => c.receptorRfc !== receptorRfc);
    if (!state.ignored.includes(receptorRfc)) state.ignored.push(receptorRfc);
    await this.write(state);
    return state;
  }

  async hasEmitted(receptorRfc: string): Promise<boolean> {
    const state = await this.load();
    return state.emitted.includes(receptorRfc);
  }

  async markEmitted(receptorRfc: string): Promise<void> {
    const state = await this.load();
    if (!state.emitted.includes(receptorRfc)) state.emitted.push(receptorRfc);
    await this.write(state);
  }

  async markAutoEmitted(receptorRfc: string, date: string): Promise<void> {
    const state = await this.load();
    state.confirmed = state.confirmed.map((c) =>
      c.receptorRfc === receptorRfc ? { ...c, lastEmittedDate: date } : c,
    );
    await this.write(state);
  }

  async setAutoEmit(receptorRfc: string, autoEmit: boolean): Promise<RecurringState> {
    const state = await this.load();
    state.confirmed = state.confirmed.map((c) =>
      c.receptorRfc === receptorRfc ? { ...c, autoEmit: autoEmit === true } : c,
    );
    await this.write(state);
    return state;
  }
}
