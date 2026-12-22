/**
 * folioStore.ts — consecutivo global por contribuyente (FEP #251 follow-up).
 *
 * El `Serie` + `Folio` del CFDI son control interno del emisor (Guía de llenado
 * Anexo 20); el identificador fiscal real es el UUID que asigna el SAT. Acá se
 * mantiene UN contador consecutivo por RFC, global para facturas y complementos
 * de pago, con defaults definidos por Fintecia cuando el usuario no configura
 * nada:
 *   - `serie`  → "A" (default, configurable en "Identidad Fiscal").
 *   - `next`   → arranca en 1 (configurable vía `folioInicial`).
 *
 * `nextFolio(rfc)` es ATÓMICO (serializado por un mutex in-process) para que dos
 * emisiones concurrentes nunca reciban el mismo folio.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export const DEFAULT_SERIE = "A";
export const DEFAULT_FOLIO_INICIAL = 1;

interface FolioEntry {
  serie: string;
  next: number;
}

type FolioState = Record<string, FolioEntry>;

export interface FolioStore {
  /** Devuelve `{ serie, folio }` y avanza el consecutivo (atómico). */
  nextFolio(rfc: string): Promise<{ serie: string; folio: string }>;
  /** Serie configurada (o el default). */
  getSerie(rfc: string): Promise<string>;
  /** Configura serie / folio inicial (Identidad Fiscal). */
  configure(rfc: string, opts: { serie?: string; folioInicial?: number }): Promise<void>;
}

function defaultFile(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "folio.json");
}

export class FileFolioStore implements FolioStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string = defaultFile()) {}

  private async read(): Promise<FolioState> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      return typeof parsed === "object" && parsed !== null
        ? (parsed as FolioState)
        : {};
    } catch {
      return {};
    }
  }

  private async write(state: FolioState): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await writeFile(this.file, JSON.stringify(state, null, 2), { mode: 0o600 });
  }

  /** Serializa read-modify-write (evita folio duplicado en concurrencia). */
  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async nextFolio(rfc: string): Promise<{ serie: string; folio: string }> {
    return this.lock(async () => {
      const state = await this.read();
      const entry = state[rfc] ?? { serie: DEFAULT_SERIE, next: DEFAULT_FOLIO_INICIAL };
      const result = { serie: entry.serie, folio: String(entry.next) };
      entry.next += 1;
      state[rfc] = entry;
      await this.write(state);
      return result;
    });
  }

  async getSerie(rfc: string): Promise<string> {
    const state = await this.read();
    return state[rfc]?.serie ?? DEFAULT_SERIE;
  }

  async configure(
    rfc: string,
    opts: { serie?: string; folioInicial?: number },
  ): Promise<void> {
    return this.lock(async () => {
      const state = await this.read();
      const entry = state[rfc] ?? { serie: DEFAULT_SERIE, next: DEFAULT_FOLIO_INICIAL };
      if (opts.serie !== undefined) entry.serie = opts.serie;
      if (opts.folioInicial !== undefined) entry.next = opts.folioInicial;
      state[rfc] = entry;
      await this.write(state);
    });
  }
}
