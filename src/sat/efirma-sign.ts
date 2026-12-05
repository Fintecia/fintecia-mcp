/**
 * Firma del nonce del challenge de e-firma (FEP #204, T7/S6).
 *
 * El backend emite un nonce (`crearReto`) y verifica la firma RSA-SHA256 del
 * nonce contra el `.cer` público. Acá el MCP firma el nonce con la `.key`
 * local de la e-firma (FIEL) y devuelve la firma en base64. La `.key` y la
 * contraseña NUNCA salen de la máquina.
 *
 * Reusa `buildCredential` (nodecfdi `Credential`) del path de emisión — la
 * e-firma y el CSD son el mismo material (`.cer` + `.key` + password) y
 * nodecfdi firma con RSA-SHA256 (PKCS#1 v1.5), que es exactamente lo que el
 * backend verifica con `crypto.verify("RSA-SHA256", …)`.
 */

import type { FielMaterial } from "./fielProvider.js";
import { buildCredential } from "./emision/csd.js";

/** Binario (forge latin1) → base64, para la firma del nonce. */
function binaryToBase64(binary: string): string {
  return Buffer.from(binary, "binary").toString("base64");
}

/**
 * Firma el nonce con la e-firma local (RSA-SHA256) y devuelve la firma en
 * base64. El dato firmado es el nonce como string UTF-8 (el mismo contrato
 * que `verificarFirma` del backend usa: `Buffer.from(nonce, "utf8")`).
 */
export function signNonce(nonce: string, material: FielMaterial): string {
  const credential = buildCredential(material);
  const signature = credential.sign(nonce, "sha256");
  return binaryToBase64(signature);
}
