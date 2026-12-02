/**
 * Ingestión de CFDI descargados: unzip del ZIP (base64) → parse → extracto
 * contable (S3). El backend recibe SOLO el extracto (`{taxpayerRfc, cfdis}`) y
 * lo pasa por `cfdiToEntry`; el XML y los campos de firma no salen de la máquina.
 */

import JSZip from "jszip";
import { parseCfdiXml } from "./cfdi/parser.js";
import { toExtractoContable } from "./cfdi/extract.js";
import type { ExtractoContable } from "./cfdi/types.js";

/**
 * Descomprime un ZIP (base64) y devuelve el XML crudo de cada entry `.xml`,
 * en orden de nombre. Reusa el mismo patrón que `fin/cfdiIndex.ts`.
 */
export async function unzipBase64Zip(
  zipBase64: string,
): Promise<Array<{ name: string; xml: string }>> {
  const buf = Buffer.from(zipBase64, "base64");
  const zip = await JSZip.loadAsync(buf);
  const out: Array<{ name: string; xml: string }> = [];
  for (const name of Object.keys(zip.files).sort()) {
    const file = zip.files[name];
    if (file.dir) continue;
    if (!name.toLowerCase().endsWith(".xml")) continue;
    out.push({ name, xml: await file.async("string") });
  }
  return out;
}

/** Parse un CFDI XML y deriva su extracto contable (S3). */
export function extractoFromXml(xml: string): ExtractoContable {
  return toExtractoContable(parseCfdiXml(xml));
}
