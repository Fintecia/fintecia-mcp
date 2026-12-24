/**
 * Emisor seal (FEP #220, T5) — cadena original + sello local (BYO-CSD).
 *
 * El CFDI 4.0 se firma con el CSD local: cadena original + RSA-SHA256 con el
 * `.key`, que nunca sale de la máquina. Reusa el mismo ecosystem nodecfdi que
 * `sat/cfdi/seal.ts` (lado de lectura), pero en sentido inverso: acá FIRMAMOS
 * el comprobante emitido en lugar de VERIFICAR un sello.
 *
 * La cadena original se calcula en TS puro (`cadena-origen.ts`), re-implementando
 * el XSLT oficial del SAT — sin Saxon-B ni Java (no podemos garantizar JVM en el
 * desktop del usuario). El crypto core (`signCadenaOriginal`) y `replaceSello`
 * son testeables offline (STRICT TDD).
 */

import { Buffer } from "node:buffer";
import { Credential } from "@nodecfdi/credentials/node";
import { buildCadenaOriginal } from "./cadena-origen.js";

/** Binario (forge latin1) → base64, para el atributo `Sello`. */
function binaryToBase64(binary: string): string {
  return Buffer.from(binary, "binary").toString("base64");
}

/**
 * Firma la cadena original con el CSD (nodecfdi `Credential.sign`, RSA-SHA256)
 * y devuelve el sello en base64. El `.key` nunca sale de la máquina.
 */
export function signCadenaOriginal(
  cadenaOriginal: string,
  credential: Credential,
): string {
  // La cadena original del SAT es UTF-8. node-forge firma la cadena como bytes
  // raw (latin1), así que la convertimos a un "binary string" de sus bytes UTF-8
  // antes de firmar: sin esto, los acentos (p.ej. "PÚBLICO", "tecnologías")
  // quedan mal codificados y el sello no verifica ante el PAC.
  const utf8Binary = Buffer.from(cadenaOriginal, "utf8").toString("latin1");
  const signature = credential.sign(utf8Binary, "sha256");
  return binaryToBase64(signature);
}

/**
 * Reemplaza el placeholder `Sello=""` (que emite T4) con el sello firmado.
 * Exige exactamente UNA ocurrencia: cero o varias lanzan, en vez de reemplazar
 * silenciosamente la primera.
 */
export function replaceSello(xml: string, selloBase64: string): string {
  const placeholder = 'Sello=""';
  const first = xml.indexOf(placeholder);
  if (first === -1) {
    throw new Error('El XML no tiene el placeholder Sello="" para reemplazar');
  }
  if (xml.indexOf(placeholder, first + placeholder.length) !== -1) {
    throw new Error('El XML tiene múltiples placeholders Sello=""');
  }
  return (
    xml.slice(0, first) +
    `Sello="${selloBase64}"` +
    xml.slice(first + placeholder.length)
  );
}

/**
 * Sella un CFDI emitido: cadena original (TS puro) + firma CSD + reemplazo del
 * `Sello`. El XML de entrada debe traer `Sello=""`.
 */
export function sealCfdi(xml: string, credential: Credential): string {
  const cadenaOriginal = buildCadenaOriginal(xml);
  const sello = signCadenaOriginal(cadenaOriginal, credential);
  return replaceSello(xml, sello);
}
