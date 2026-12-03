/**
 * Cifrado en reposo de la data local del MCP (FEP #220, issue #230).
 *
 * Cifra los zips descargados y los CFDI emitidos con AES-256-GCM: el contenido
 * local deja de estar en texto plano (hoy solo 0700/0600). La clave (32 bytes)
 * vive SOLO en el keychain del SO — mismo patrón que la contraseña de la
 * e-firma. Detalle de implementación no público.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12; // GCM recomienda 12 bytes.
const TAG_LEN = 16; // auth tag de GCM.

/** Genera una clave AES-256 aleatoria (32 bytes) para el cifrado en reposo. */
export function generateKey(): Buffer {
  return randomBytes(32);
}

/** Cifra un buffer con AES-256-GCM; devuelve iv || tag || ciphertext. */
export function encryptBuffer(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]);
}

/** Descifra un buffer producido por `encryptBuffer`. Lanza si el tag no valida. */
export function decryptBuffer(payload: Buffer, key: Buffer): Buffer {
  if (payload.length < IV_LEN + TAG_LEN) {
    throw new Error("payload cifrado inválido");
  }
  const iv = payload.subarray(0, IV_LEN);
  const tag = payload.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const enc = payload.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

/** Cifra texto (UTF-8) → base64. */
export function encryptSecret(plaintext: string, key: Buffer): string {
  return encryptBuffer(Buffer.from(plaintext, "utf8"), key).toString("base64");
}

/** Descifra base64 → texto (UTF-8). */
export function decryptSecret(payload: string, key: Buffer): string {
  return decryptBuffer(Buffer.from(payload, "base64"), key).toString("utf8");
}

/** Contrato de cifrado de texto (testeable sin crypto real). */
export interface Cifrado {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/** Adaptador de texto a la forma `Cifrado` con una clave ya resuelta. */
export function cifradoConClave(key: Buffer): Cifrado {
  return {
    encrypt: (plaintext) => encryptSecret(plaintext, key),
    decrypt: (ciphertext) => decryptSecret(ciphertext, key),
  };
}

/** Contrato de cifrado binario (zips): cifra/descifra buffers. */
export interface CifradoBinario {
  encrypt(plain: Buffer): Promise<Buffer>;
  decrypt(cipher: Buffer): Promise<Buffer>;
}

/**
 * Adaptador binario con clave lazy (keychain): resuelve y cachea la clave la
 * primera vez; después cifra/descifra en sync sobre la clave cacheada.
 */
export function cifradoBinarioLazy(getKey: () => Promise<Buffer>): CifradoBinario {
  let cached: Promise<Buffer> | null = null;
  const key = (): Promise<Buffer> => (cached ??= getKey());
  return {
    async encrypt(plain) {
      return encryptBuffer(plain, await key());
    },
    async decrypt(cipher) {
      return decryptBuffer(cipher, await key());
    },
  };
}
