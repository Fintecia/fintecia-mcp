/**
 * Emisor types (FEP #220, T4) — input para generar un CFDI 4.0 (ingreso).
 *
 * Distintos de los tipos de LECTURA (`sat/cfdi/types.ts`): acá el shape es el
 * de ENTRADA del emisor. El `Sello` NO va acá: se calcula en T5; el generador
 * emite un `Sello=""` placeholder que T5 reemplaza.
 */

export interface EmisorInput {
  rfc: string;
  nombre: string;
  regimenFiscal: string;
}

export interface ReceptorInput {
  rfc: string;
  nombre: string;
  codigoPostal: string;
  regimenFiscalReceptor: string;
  usoCfdi: string;
}

/**
 * Traslado de impuesto (IVA/ISR) sobre un concepto.
 *
 * `base` es la base gravable del traslado (NO se deriva: el caller —T5, que
 * también valida la aritmética— la calcula explícitamente). Para el caso común
 * (un IVA "Tasa" sobre todo el concepto) `base === concepto.cantidad *
 * valorUnitario`. Para "Exento" la base es 0.
 */
export interface TrasladoInput {
  /** "002" IVA, "001" ISR. */
  impuesto: string;
  /** "Tasa" | "Cuota" | "Exento". */
  tipoFactor: 'Tasa' | 'Cuota' | 'Exento';
  /** Fracción (0.16 = 16%). Null para Exento. */
  tasaOCuota: number | null;
  /** Base gravable. 0 para Exento. */
  base: number;
  /** Importe del impuesto (0 para Exento). */
  importe: number;
}

export interface ConceptoInput {
  claveProdServ: string;
  cantidad: number;
  claveUnidad: string;
  descripcion: string;
  valorUnitario: number;
  /** "01" | "02" | "03" (catálogo c_ObjetoImp). */
  objetoImp: string;
  traslados?: TrasladoInput[];
  /** Impuestos retenidos (ISR/IVA retención) — mismo shape que `Traslado`. */
  retenciones?: TrasladoInput[];
}

export interface FacturaInput {
  serie: string;
  folio: string;
  /** ISO-8601 con T (SAT exige precisión de segundos). */
  fecha: string;
  formaPago: string;
  metodoPago: 'PUE' | 'PPD';
  moneda: string;
  exportacion: string;
  lugarExpedicion: string;
  emisor: EmisorInput;
  receptor: ReceptorInput;
  conceptos: ConceptoInput[];
  /**
   * Número de serie del CSD (decimal, del `.cer`). Equivale a
   * `fiel.getCertificateSerial()` en `fiel/fiel.ts`.
   */
  noCertificado: string;
  /**
   * Certificado del CSD en base64 SIN cabeceras PEM ni saltos de línea (como lo
   * exige el atributo `Certificado` del CFDI). `generateCfdiXml` normaliza desde
   * PEM vía `certificadoToBase64`, así que acepta ambas formas.
   */
  certificado: string;
}
