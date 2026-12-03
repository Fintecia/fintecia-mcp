import type { CredencialTipo } from "../fiel/store.js";

/**
 * FIEL material provider (T2).
 *
 * The FIEL password is held ONLY in the OS keychain (never persisted in the
 * file store, never logged, never uploaded). `load(rfc)` returns the `.cer` +
 * `.key` (password-encrypted PEM) plus the keychain-held password for this
 * session. The key/password must never be logged nor leave the machine.
 *
 * T1b wires the OS keychain / onboarding behind this same port; T2 ships only
 * the interface + a minimal in-memory implementation so the download flow is
 * fully typed and testable.
 */

export interface FielMaterial {
  /** .cer content (public). */
  cer: string;
  /** .key content (private, password-encrypted PEM). */
  key: string;
  /** Password to decrypt the .key (re-entered per session, never persisted). */
  password: string;
}

export interface FielProvider {
  load(rfc: string, tipo?: CredencialTipo): Promise<FielMaterial | null>;
}

export class InMemoryFielProvider implements FielProvider {
  private readonly entries = new Map<string, FielMaterial>();

  set(rfc: string, material: FielMaterial, tipo: CredencialTipo = "fiel"): void {
    this.entries.set(`${rfc.toUpperCase()}:${tipo}`, material);
  }

  async load(rfc: string, tipo: CredencialTipo = "fiel"): Promise<FielMaterial | null> {
    return this.entries.get(`${rfc.toUpperCase()}:${tipo}`) ?? null;
  }
}
