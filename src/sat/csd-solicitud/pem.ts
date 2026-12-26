// Conversión PEM ↔ DER para el material de la e-firma.
//
// El store de Identidad Fiscal guarda el .cer y el .key como PEM (strings con
// cabecera -----BEGIN…-----), pero el motor generarCSD espera los bytes DER
// (X.509 y PKCS#8 EncryptedPrivateKeyInfo respectivamente). Acá vive el puente.

import { base64, deBinario } from "./bytes.js";

const PEM_RE = /-----BEGIN [A-Z0-9 ]+-----([\s\S]*?)-----END [A-Z0-9 ]+-----/;

/**
 * PEM (o base64 suelto) → bytes DER.
 * Acepta cualquier label ("CERTIFICATE", "ENCRYPTED PRIVATE KEY", …). Si no hay
 * cabecera PEM, asume que el cuerpo ya es base64 del DER.
 */
export function pemToDer(pem: string): Uint8Array {
  const m = PEM_RE.exec(pem);
  const b64 = (m ? m[1] : pem).replace(/\s+/g, "");
  return deBinario(atob(b64));
}

/** bytes DER → PEM con el label indicado (líneas de 64 columnas). */
export function derToPem(der: Uint8Array, label: string): string {
  const b64 = base64(der);
  const lines = b64.match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
}
