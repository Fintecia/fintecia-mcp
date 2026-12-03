import type { FielProvider, FielMaterial } from "./fielProvider.js";
import type { FielStore, CredencialTipo } from "../fiel/store.js";
import { type Keychain, fielKeychainKey } from "../keychain/keychain.js";

/**
 * Keychain-backed FielProvider: loads the .cer + .key from the FielStore and
 * the password from the OS keychain. Returns null when the credencial or the
 * password is missing (the caller surfaces a clear "re-run onboarding" error).
 */
export class KeychainFielProvider implements FielProvider {
  constructor(
    private readonly fielStore: FielStore,
    private readonly keychain: Keychain,
  ) {}

  async load(rfc: string, tipo: CredencialTipo = "fiel"): Promise<FielMaterial | null> {
    const rfcUpper = rfc.toUpperCase();
    const creds = await this.fielStore.load(rfcUpper, tipo);
    if (!creds) return null;

    const password = await this.keychain.get(fielKeychainKey(rfcUpper, tipo));
    if (password === null) {
      // El mensaje de la e-firma (FIEL) se mantiene IDÉNTICO al baseline (no
      // romper output existente); el CSD tiene su propio mensaje.
      if (tipo === "csd") {
        throw new Error(
          `El CSD del RFC ${rfcUpper} está registrado, pero su contraseña no ` +
            `está en el keyring. Vuelve a correr el onboarding para reingresarla.`,
        );
      }
      throw new Error(
        `La e-firma del RFC ${rfcUpper} está registrada, pero su contraseña no ` +
          `está en el keyring. Vuelve a correr fintecia_login para reingresarla ` +
          `(vinculación T1b).`,
      );
    }

    return { cer: creds.certPem, key: creds.keyPem, password };
  }
}

/** Persist the credencial password into the keychain (called during onboarding). */
export async function saveFielPassword(
  keychain: Keychain,
  rfc: string,
  password: string,
  tipo: CredencialTipo = "fiel",
): Promise<void> {
  await keychain.set(fielKeychainKey(rfc, tipo), password);
}
