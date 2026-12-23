/**
 * ignoredCandidates.ts — RFCs de candidatos a cliente que el usuario "Ignoró"
 * (dismiss) en la pantalla Clientes (issue #256 W4).
 *
 * Persiste en `~/.fintecia/mcp/ignored-candidates.json` (permisos 0600), igual
 * que `recurringStore.ts`. El endpoint `/api/candidates` usa `list()` para no
 * volver a sugerir un RFC descartado.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export interface IgnoredCandidatesStore {
  /** RFCs ignorados, normalizados a UPPER. */
  list(): Promise<Set<string>>;
  /** Marca un RFC como ignorado (normaliza a UPPER, no duplica). */
  add(rfc: string): Promise<void>;
}

function defaultFile(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "ignored-candidates.json");
}

function normalize(rfc: string): string {
  return rfc.trim().toUpperCase();
}

export class FileIgnoredCandidatesStore implements IgnoredCandidatesStore {
  constructor(private readonly file: string = defaultFile()) {}

  private async readRfcs(): Promise<string[]> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((x): x is string => typeof x === "string");
    } catch {
      return [];
    }
  }

  async list(): Promise<Set<string>> {
    const rfcs = await this.readRfcs();
    return new Set(rfcs.map(normalize).filter((r) => r !== ""));
  }

  async add(rfc: string): Promise<void> {
    const norm = normalize(rfc);
    if (!norm) return;
    const current = await this.readRfcs();
    if (current.some((r) => normalize(r) === norm)) return;
    current.push(norm);
    await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await writeFile(this.file, JSON.stringify(current, null, 2), { mode: 0o600 });
  }
}
