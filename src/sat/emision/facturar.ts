/**
 * Orquestación "facturar en un clic" (FEP #220, T10 / S10).
 *
 * Une S4–S7 en un solo flujo, en el orden del Anexo 20:
 *   cargar CSD (BYO-CSD) → armar FacturaInput → generar XML → sellar →
 *   validar pre-timbre → timbrar (router PAC salud/costo) → guardar local
 *   cifrado → derivar extracto contable (para `cfdiToEntry` del backend).
 *
 * Si la validación pre-timbre falla, NO se timbra (no se gasta un folio en un
 * XML inválido). El `.key` y el password nunca salen de la máquina.
 *
 * `facturar` es puro respecto de sus dependencias (todas inyectables) para
 * STRICT TDD: `loadFiel`, los PACs, el store local y el reloj.
 */

import type {
  FacturaInput,
  ReceptorInput,
  ConceptoInput,
} from "./types.js";
import type { FielMaterial } from "../fielProvider.js";
import type { CredencialTipo } from "../../fiel/store.js";
import type { ExtractoContable } from "../cfdi/types.js";
import type { PacTimbrePort } from "../timbre/types.js";
import type { EmitidosStore } from "./emitidos-store.js";
import { buildCredential, emisorFromCredential } from "./csd.js";
import { generateCfdiXml } from "./generator.js";
import { sealCfdi } from "./seal.js";
import { validarPreTimbre } from "./validar.js";
import { PacTimbreRouter } from "../timbre/router.js";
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

/** Dependencias inyectables (todas) — testeable sin PAC real ni keychain. */
export interface FacturarDeps {
  loadFiel: (rfc: string, tipo?: CredencialTipo) => Promise<FielMaterial | null>;
  pacs: PacTimbrePort[];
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

  const router = new PacTimbreRouter(deps.pacs);
  const { uuid, xmlTimbrado } = await router.stamp(xmlSellado);

  const procesado = await procesarCfdiEmitido(xmlTimbrado, deps.emitidosStore);

  return {
    uuid,
    xmlTimbrado,
    localPath: procesado.path,
    extracto: procesado.extracto,
  };
}
