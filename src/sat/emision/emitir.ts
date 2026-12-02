/**
 * Procesamiento del CFDI emitido (FEP #220, T7 / S7).
 *
 * Tras timbrar (T6), el CFDI emitido pasa por el MISMO flujo que un descargado:
 * se parsea localmente, se deriva el EXTRACTO contable (S3 — el XML y los
 * campos de firma nunca salen de la máquina) y se guarda la copia local por
 * mes. El extracto se sube al backend, que lo pasa por `cfdiToEntry`.
 */

import { parseCfdiXml } from "../cfdi/parser.js";
import { toExtractoContable } from "../cfdi/extract.js";
import type { ExtractoContable } from "../cfdi/types.js";
import type { EmitidosStore } from "./emitidos-store.js";

export interface ProcesarEmitidoResult {
  /** UUID del TimbreFiscalDigital (identifica el CFDI emitido). */
  uuid: string;
  /** Ruta del archivo local guardado (por mes). */
  path: string;
  /** Extracto contable a subir al backend (cfdiToEntry). */
  extracto: ExtractoContable;
}

/**
 * Parse el CFDI timbrado, deriva su extracto contable y guarda la copia local
 * por mes. Devuelve el extracto listo para el upload (el backend corre el
 * `cfdiToEntry` y el XML NO se persiste en la nube).
 */
export async function procesarCfdiEmitido(
  xmlTimbrado: string,
  store: EmitidosStore,
): Promise<ProcesarEmitidoResult> {
  const cfdi = parseCfdiXml(xmlTimbrado);
  const extracto = toExtractoContable(cfdi);
  const file = await store.save(extracto.uuid, xmlTimbrado, extracto.fecha);
  return { uuid: extracto.uuid, path: file, extracto };
}
