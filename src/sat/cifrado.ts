/**
 * Cifrado en reposo de la data local del MCP (FEP #220, issue #230).
 *
 * Cifra los zips descargados y los CFDI emitidos con AES-256-GCM: el contenido
 * local deja de estar en texto plano (hoy solo 0700/0600). El payload cifrado
 * es base64(iv || authTag || ciphertext). La clave (32 bytes) vive SOLO en el
 * keychain del SO — mismo patrón que la contraseña de la e-firma.
 *
 * Detalle de implementación no público (no se documenta en el repo público).
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12; // GCM recomienda 12 bytes.
const TAG_LEN = 16; // auth tag de GCM.

/** Genera una clave AES-256 aleatoria (32 bytes) para el cifrado en reposo. */
export function generateKey(): Buffer {
  return randomBytes(32);
}

/** Cifra `plaintext` con AES-256-GCM; devuelve base64(iv || tag || ciphertext). */
export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

/** Descifra un payload producido por `encryptSecret`. Lanza si el tag no valida. */
export function decryptSecret(payload: string, key: Buffer): string {
  const buf = Buffer.from(payload, "base64");
  if (buf.length < IV_LEN + TAG_LEN) {
    throw new Error("payload cifrado inválido");
  }
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const enc = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

/** Contrato de cifrado que los stores inyectan (testeable sin crypto real). */
export interface Cifrado {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/** Adaptador de `encryptSecret`/`decryptSecret` a la forma `Cifrado`. */
export function cifradoConClave(key: Buffer): Cifrado {
  return {
    encrypt: (plaintext) => encryptSecret(plaintext, key),
    decrypt: (ciphertext) => decryptSecret(ciphertext, key),
  };
}
