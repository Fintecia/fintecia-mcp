/**
 * Orquestación "facturar en un clic" (FEP #220, T10 / S10).
 *
 * Une S4–S7 en un solo flujo, en el orden del Anexo 20:
 *   cargar CSD (BYO-CSD) → armar FacturaInput → generar XML → sellar →
 *   validar pre-timbre → timbrar (vía backend, S6) → guardar local
 *   cifrado → derivar extracto contable (para `cfdiToEntry` del backend).
 *
 * Si la validación pre-timbre falla, NO se timbra (no se gasta un folio en un
 * XML inválido). El `.key` y el password nunca salen de la máquina.
 *
 * `facturar` es puro respecto de sus dependencias (todas inyectables) para
 * STRICT TDD: `loadFiel`, el `stamp` (backend), el store local y el reloj.
 */

import type {
  FacturaInput,
  ReceptorInput,
  ConceptoInput,
} from "./types.js";
import type { FielMaterial } from "../fielProvider.js";
import type { CredencialTipo } from "../../fiel/store.js";
import type { ExtractoContable } from "../cfdi/types.js";
import type { EmitidosStore } from "./emitidos-store.js";
import { buildCredential, emisorFromCredential } from "./csd.js";
import { generateCfdiXml } from "./generator.js";
import { sealCfdi } from "./seal.js";
import { validarPreTimbre } from "./validar.js";
import { procesarCfdiEmitido } from "./emitir.js";

/** Formatea un `Date` como el `Fecha` del CFDI (`YYYY-MM-DDTHH:mm:ss`, hora local). */
export function formatSatFecha(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** Entrada del flujo de emisión (lo que el agente le pide al usuario). */
export interface FacturarInput {
  /** RFC de la e-firma/CSD local a usar (clave del FielProvider). */
  emisorRfc: string;
  /** Régimen fiscal del emisor (no vive en el CSD; lo aporta el contribuyente). */
  emisorRegimenFiscal: string;
  /**
   * Razón social EXACTA del emisor (capturada en "Perfil fiscal"), cuando está.
   * Gana sobre el CN del cert: el PAC valida el Nombre contra el registro del
   * SAT y el CN puede diferir (CFDI40139). Si viene vacía/ausente, se usa el CN.
   */
  emisorNombre?: string;
  receptor: ReceptorInput;
  conceptos: ConceptoInput[];
  formaPago: string;
  metodoPago: "PUE" | "PPD";
  moneda: string;
  exportacion: string;
  lugarExpedicion: string;
  serie?: string;
  folio?: string;
}

/** Dependencias inyectables (todas) — testeable sin red (backend) ni keychain. */
export interface FacturarDeps {
  loadFiel: (rfc: string, tipo?: CredencialTipo) => Promise<FielMaterial | null>;
  /** Timbra el XML sellado vía backend y devuelve UUID + XML timbrado. */
  stamp: (xmlSellado: string) => Promise<{ uuid: string; xmlTimbrado: string }>;
  emitidosStore: EmitidosStore;
  now?: () => Date;
}

export interface FacturarResult {
  /** UUID del TimbreFiscalDigital. */
  uuid: string;
  /** XML completo ya timbrado. */
  xmlTimbrado: string;
  /** Ruta del archivo local guardado (por mes). */
  localPath: string;
  /** Extracto contable listo para subir al backend (`cfdiToEntry`). */
  extracto: ExtractoContable;
}

export async function facturar(
  input: FacturarInput,
  deps: FacturarDeps,
): Promise<FacturarResult> {
  // La emisión firma con el CSD (Certificado de Sello Digital), NO la e-firma.
  const material = await deps.loadFiel(input.emisorRfc, "csd");
  if (!material) {
    throw new Error(
      `No hay CSD registrado para el RFC ${input.emisorRfc}. Carga tu CSD ` +
        `en "Identidad Fiscal" antes de facturar.`,
    );
  }

  const credential = buildCredential(material);
  const { emisor, noCertificado, certificado } = emisorFromCredential(
    credential,
    input.emisorRegimenFiscal,
    input.emisorNombre,
  );

  const factura: FacturaInput = {
    serie: input.serie ?? "",
    folio: input.folio ?? "",
    fecha: formatSatFecha((deps.now ?? (() => new Date()))()),
    formaPago: input.formaPago,
    metodoPago: input.metodoPago,
    moneda: input.moneda,
    exportacion: input.exportacion,
    lugarExpedicion: input.lugarExpedicion,
    emisor,
    receptor: input.receptor,
    conceptos: input.conceptos,
    noCertificado,
    certificado,
  };

  const xmlSinSello = generateCfdiXml(factura);
  const xmlSellado = sealCfdi(xmlSinSello, credential);

  const errores = validarPreTimbre(xmlSellado, credential);
  if (errores.length > 0) {
    throw new Error(`Validación pre-timbre falló: ${errores.join("; ")}`);
  }

  const { uuid, xmlTimbrado } = await deps.stamp(xmlSellado);

  const procesado = await procesarCfdiEmitido(xmlTimbrado, deps.emitidosStore);

  return {
    uuid,
    xmlTimbrado,
    localPath: procesado.path,
    extracto: procesado.extracto,
  };
}
