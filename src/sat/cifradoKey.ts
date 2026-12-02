/**
 * Clave del cifrado en reposo (issue #230).
 *
 * La clave AES-256 (32 bytes) se genera una vez y se guarda en el keychain del
 * SO — igual que la contraseña de la e-firma. Nunca se persiste en el store ni
 * se loguea. Detalle de implementación no público.
 */

import type { Keychain } from "../keychain/keychain.js";
import { generateKey } from "./cifrado.js";

const CIFRADO_KEYCHAIN_KEY = "cifrado-reposo";

export class KeychainCifradoKey {
  constructor(private readonly keychain: Keychain) {}

  /** Devuelve la clave (la crea y la guarda en el keychain la primera vez). */
  async getKey(): Promise<Buffer> {
    const b64 = await this.keychain.get(CIFRADO_KEYCHAIN_KEY);
    if (b64) {
      return Buffer.from(b64, "base64");
    }
    const key = generateKey();
    await this.keychain.set(CIFRADO_KEYCHAIN_KEY, key.toString("base64"));
    return key;
  }
}
