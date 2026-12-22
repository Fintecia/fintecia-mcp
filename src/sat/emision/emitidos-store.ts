/**
 * Store local de CFDI emitidos (FEP #220, T7 / S7).
 *
 * El MCP guarda el CFDI timbrado LOCALMENTE, organizado POR MES y navegable, en
 * `~/.fintecia/mcp/emitidos/{YYYY-MM}/{uuid}.xml`. Es la "ventana corta" que el
 * usuario puede consultar hasta que la descarga automática del SAT (mcp #21) lo
 * valide y borre la copia local (el SAT es la fuente durable).
 *
 * El CIFRADO en reposo es un detalle de implementación no público (issue #230):
 * se aplica sobre este store, no cambia su forma (mes + uuid).
 *
 * Security: owner-only (0700 dirs / 0600 files), igual que `sat/artifacts.ts`.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import type { CifradoBinario } from "../cifrado.js";

const MES_RE = /^\d{4}-\d{2}$/;
// uuid (con guiones) + serie/folio; sin `.` ni `/` para no escapar del baseDir.
const SEGMENT_RE = /^[A-Za-z0-9_-]+$/;

/** Deriva "YYYY-MM" de una fecha ISO-8601 (SAT exige precisión de segundos). */
export function monthOf(fecha: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(fecha.trim());
  if (!m) {
    throw new Error(`fecha inválida para mes: ${fecha}`);
  }
  return `${m[1]}-${m[2]}`;
}

function safe(segment: string): string {
  if (!SEGMENT_RE.test(segment)) {
    throw new Error(`invalid emitido segment: ${segment}`);
  }
  return segment;
}

export interface EmitidosStore {
  /** Guarda el CFDI timbrado por mes y devuelve la ruta del archivo. */
  save(uuid: string, xmlTimbrado: string, fecha: string): Promise<string>;
  /** Lista los nombres de archivo (`<uuid>.xml`) de un mes, ordenados. */
  list(mes: string): Promise<string[]>;
  /** Lista los meses (`YYYY-MM`) que tienen emitidos guardados, ordenados. */
  months(): Promise<string[]>;
  /** Lee (y descifra) un CFDI emitido guardado; null si no existe. */
  load(uuid: string, mes: string): Promise<string | null>;
  /** Borra un CFDI guardado (p. ej. tras validar con la descarga SAT). */
  remove(uuid: string, mes: string): Promise<void>;
}

export class FileEmitidosStore implements EmitidosStore {
  constructor(
    private readonly baseDir: string = defaultEmitidosDir(),
    private readonly cifrado?: CifradoBinario,
  ) {}

  private dirFor(mes: string): string {
    if (!MES_RE.test(mes)) {
      throw new Error(`invalid mes: ${mes}`);
    }
    return path.join(this.baseDir, mes);
  }

  async save(uuid: string, xmlTimbrado: string, fecha: string): Promise<string> {
    const mes = monthOf(fecha);
    const dir = this.dirFor(mes);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `${safe(uuid)}.xml`);
    // Cifrado en reposo (issue #230): el XML timbrado NO queda en texto plano.
    const data = this.cifrado
      ? (await this.cifrado.encrypt(Buffer.from(xmlTimbrado, "utf8"))).toString("base64")
      : xmlTimbrado;
    await fs.writeFile(file, data, { mode: 0o600 });
    return file;
  }

  async list(mes: string): Promise<string[]> {
    const dir = this.dirFor(mes);
    try {
      const entries = await fs.readdir(dir);
      return entries.filter((e) => e.endsWith(".xml")).sort();
    } catch {
      return [];
    }
  }

  async months(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      return entries
        .filter((e) => e.isDirectory() && MES_RE.test(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      return [];
    }
  }

  async load(uuid: string, mes: string): Promise<string | null> {
    const dir = this.dirFor(mes);
    try {
      const data = await fs.readFile(path.join(dir, `${safe(uuid)}.xml`), "utf8");
      return this.cifrado
        ? (await this.cifrado.decrypt(Buffer.from(data, "base64"))).toString("utf8")
        : data;
    } catch {
      return null;
    }
  }

  async remove(uuid: string, mes: string): Promise<void> {
    const dir = this.dirFor(mes);
    await fs.rm(path.join(dir, `${safe(uuid)}.xml`), { force: true });
  }
}

function defaultEmitidosDir(): string {
  return path.join(os.homedir(), ".fintecia", "mcp", "emitidos");
}
