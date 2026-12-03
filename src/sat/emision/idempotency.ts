/**
 * Idempotency del "facturar en un clic" (FEP #220).
 *
 * Un caller (agente o webapp) manda un `idempotencyKey` único por emisión. Si
 * el mismo key se reintenta (timeout, redrop), se devuelve el resultado ya
 * guardado en vez de re-timbrar (que gastaría otro folio + PAC). Persistente:
 * un JSON `key → { uuid, total }` en `~/.fintecia/mcp/emitir-idempotency.json`.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

export interface IdempotencyRecord {
  uuid: string;
  total: number;
}

export interface IdempotencyStore {
  get(key: string): Promise<IdempotencyRecord | null>;
  set(key: string, record: IdempotencyRecord): Promise<void>;
}

export class FileIdempotencyStore implements IdempotencyStore {
  constructor(private readonly file: string = defaultIdempotencyFile()) {}

  private async read(): Promise<Record<string, IdempotencyRecord>> {
    try {
      const raw = await fs.readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      return typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, IdempotencyRecord>)
        : {};
    } catch {
      return {};
    }
  }

  async get(key: string): Promise<IdempotencyRecord | null> {
    return (await this.read())[key] ?? null;
  }

  async set(key: string, record: IdempotencyRecord): Promise<void> {
    const map = await this.read();
    map[key] = record;
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await fs.writeFile(this.file, JSON.stringify(map), { mode: 0o600 });
  }
}

function defaultIdempotencyFile(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "emitir-idempotency.json");
}
