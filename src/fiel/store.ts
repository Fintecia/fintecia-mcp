import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

/**
 * Identidad Fiscal storage — multi-taxpayer, keyed by RFC, con DOS credenciales:
 *   - `fiel` (e-firma): autenticación SAT (descarga de CFDI).
 *   - `csd` (Certificado de Sello Digital): firma/timbrado (emisión).
 *
 * Ambas son un par `.cer` + `.key` (la `.key` cifrada con su contraseña). La
 * contraseña vive SOLO en el keychain del SO, nunca en el store ni en logs.
 *
 * Security model (S2): la `.key` nunca sale de la máquina. El `.cer` es público.
 */

export type CredencialTipo = "fiel" | "csd";

export interface FielCredentials {
  rfc: string;
  tipo: CredencialTipo;
  certPem: string; // .cer content (public)
  keyPem: string; // .key content (private, password-encrypted PEM)
}

export interface FielStore {
  store(fiel: FielCredentials): Promise<void>;
  load(rfc: string, tipo?: CredencialTipo): Promise<FielCredentials | null>;
  list(): Promise<string[]>; // stored RFCs (multi-taxpayer)
  remove(rfc: string, tipo?: CredencialTipo): Promise<void>;
  /** Guarda la .key del CSD generado (pendiente de .cer). */
  storeCsdKey(rfc: string, keyPem: string): Promise<void>;
  /** Devuelve la .key pendiente del CSD (si hay), o null. */
  loadCsdKey(rfc: string): Promise<string | null>;
  /** RFCs con una .key de CSD pendiente (sin .cer todavía). */
  listPendingCsd(): Promise<string[]>;
  /** true si hay una .key de CSD guardada sin .cer (CSD pendiente de completar). */
  hasPendingCsd(rfc: string): Promise<boolean>;
  /** Escribe el .cer del CSD junto a la .key ya guardada (completa el CSD). */
  completeCsd(rfc: string, certPem: string): Promise<void>;
}

function sanitizeRfc(rfc: string): string {
  // RFC is alphanumeric; defensive guard against path traversal.
  if (!/^[A-ZÑ&0-9]{12,13}$/.test(rfc)) {
    throw new Error(`invalid RFC for storage: ${rfc}`);
  }
  return rfc;
}

/** Nombres de archivo por tipo de credencial (fiel = backward-compat). */
function certFile(tipo: CredencialTipo): string {
  return tipo === "csd" ? "certificate.csd.cer" : "certificate.cer";
}
function keyFile(tipo: CredencialTipo): string {
  return tipo === "csd" ? "private.csd.key" : "private.key";
}

export class FileFielStore implements FielStore {
  constructor(private readonly baseDir: string = defaultBaseDir()) {}

  private dirFor(rfc: string): string {
    return path.join(this.baseDir, sanitizeRfc(rfc));
  }

  async store(fiel: FielCredentials): Promise<void> {
    const dir = this.dirFor(fiel.rfc);
    await fs.mkdir(dir, { recursive: true });
    // 0600: owner-only — la .key no debe ser world-readable.
    await fs.writeFile(path.join(dir, certFile(fiel.tipo)), fiel.certPem, { mode: 0o600 });
    await fs.writeFile(path.join(dir, keyFile(fiel.tipo)), fiel.keyPem, { mode: 0o600 });
  }

  async load(rfc: string, tipo: CredencialTipo = "fiel"): Promise<FielCredentials | null> {
    const dir = this.dirFor(rfc);
    try {
      const [certPem, keyPem] = await Promise.all([
        fs.readFile(path.join(dir, certFile(tipo)), "utf8"),
        fs.readFile(path.join(dir, keyFile(tipo)), "utf8"),
      ]);
      return { rfc: sanitizeRfc(rfc), tipo, certPem, keyPem };
    } catch {
      return null;
    }
  }

  async list(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      return entries
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .filter((name) => /^[A-ZÑ&0-9]{12,13}$/.test(name))
        .sort();
    } catch {
      return [];
    }
  }

  async remove(rfc: string, tipo: CredencialTipo = "fiel"): Promise<void> {
    const dir = this.dirFor(rfc);
    await Promise.all([
      fs.rm(path.join(dir, certFile(tipo)), { force: true }),
      fs.rm(path.join(dir, keyFile(tipo)), { force: true }),
    ]);
    // Si el directorio quedó vacío, lo borra.
    try {
      const remaining = await fs.readdir(dir);
      if (remaining.length === 0) await fs.rmdir(dir);
    } catch {
      // dir inexistente → ya estaba limpio.
    }
  }

  async storeCsdKey(rfc: string, keyPem: string): Promise<void> {
    const dir = this.dirFor(rfc);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, keyFile("csd")), keyPem, { mode: 0o600 });
  }

  async loadCsdKey(rfc: string): Promise<string | null> {
    const dir = this.dirFor(rfc);
    try {
      return await fs.readFile(path.join(dir, keyFile("csd")), "utf8");
    } catch {
      return null;
    }
  }

  async listPendingCsd(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      const pendientes: string[] = [];
      for (const e of entries) {
        if (!e.isDirectory() || !/^[A-ZÑ&0-9]{12,13}$/.test(e.name)) continue;
        const hasKey = await this.exists(path.join(this.baseDir, e.name, keyFile("csd")));
        const hasCert = await this.exists(path.join(this.baseDir, e.name, certFile("csd")));
        if (hasKey && !hasCert) pendientes.push(e.name);
      }
      return pendientes.sort();
    } catch {
      return [];
    }
  }

  async hasPendingCsd(rfc: string): Promise<boolean> {
    const dir = this.dirFor(rfc);
    const hasKey = await this.exists(path.join(dir, keyFile("csd")));
    const hasCert = await this.exists(path.join(dir, certFile("csd")));
    return hasKey && !hasCert;
  }

  async completeCsd(rfc: string, certPem: string): Promise<void> {
    const dir = this.dirFor(rfc);
    await fs.writeFile(path.join(dir, certFile("csd")), certPem, { mode: 0o600 });
  }

  private async exists(p: string): Promise<boolean> {
    try {
      await fs.access(p);
      return true;
    } catch {
      return false;
    }
  }
}

function defaultBaseDir(): string {
  return path.join(os.homedir(), ".fintecia", "fiel");
}
