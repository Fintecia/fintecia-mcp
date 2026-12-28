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
 * Nodo `InformacionGlobal` del CFDI 4.0 (FEP #267) — factura global a Público
 * en General (Receptor `XAXX010101000`).
 *
 * `meses` es un ÚNICO código de 2 dígitos (`01`–`18`): el XSD `c_Meses` es una
 * enumeración de valor único, NO una lista separada por espacios. `01`–`12`
 * para periodicidad ≠ Bimestre; `13`–`18` solo para Bimestre (05) y exige
 * régimen 621 (Incorporación Fiscal) del EMISOR.
 */
export interface InformacionGlobalInput {
  /** `c_Periodicidad`: 01 Día · 02 Semana · 03 Quincena · 04 Mes · 05 Bimestre. */
  periodicidad: string;
  /** Un único código `c_Meses` (`01`–`18`), no una lista. */
  meses: string;
  /** Año de 4 dígitos, evaluado contra la `Fecha` del comprobante. */
  año: string;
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
  /**
   * Nodo `InformacionGlobal` (factura global a Público en General, FEP #267).
   * Opcional: presente solo cuando el Receptor es `XAXX010101000`.
   */
  informacionGlobal?: InformacionGlobalInput;
}

/**
 * Documento relacionado (factura PPD) dentro de un `pago20:Pago` del REC.
 * Los importes (`impSaldoAnt`, `impPagado`, `impSaldoInsoluto`) y
 * `numParcialidad` son DERIVADOS — nunca los aporta el usuario.
 */
export interface DoctoRelacionadoInput {
  /** UUID de la factura PPD que se está pagando. */
  idDocumento: string;
  /** Moneda del documento relacionado (MonedaDR). */
  monedaDR: string;
  /** Tipo de cambio del pago respecto a MonedaDR (EquivalenciaDR, opcional). */
  equivalenciaDR?: number;
  /** Número de parcialidad (1 para el primer pago, +1 por cada REC previo). */
  numParcialidad: number;
  /** Saldo insoluto ANTES de este pago. */
  impSaldoAnt: number;
  /** Importe que se paga en este REC. */
  impPagado: number;
  /** Saldo insoluto DESPUÉS de este pago. */
  impSaldoInsoluto: number;
  /** Objeto de impuesto del documento (c_ObjetoImp, "02" típico). */
  objetoImpDR: string;
}

/** Un pago dentro del complemento `pago20:Pagos` del REC. */
export interface PagoInput {
  /** Fecha del pago (ISO-8601, precisión de segundos). */
  fechaPago: string;
  formaDePagoP: string;
  monedaP: string;
  /** Tipo de cambio (opcional; requerido si MonedaP != MXN). */
  tipoCambioP?: number;
  monto: number;
  numOperacion?: string;
  doctosRelacionados: DoctoRelacionadoInput[];
}

/**
 * Input del generador del REC (comprobante `TipoDeComprobante="P"`).
 * SubTotal/Total son siempre 0 y Moneda siempre "XXX" — no van acá.
 */
export interface RecInput {
  serie: string;
  folio: string;
  /** ISO-8601 con T (SAT exige precisión de segundos). */
  fecha: string;
  exportacion: string;
  lugarExpedicion: string;
  emisor: EmisorInput;
  receptor: ReceptorInput;
  pagos: PagoInput[];
  noCertificado: string;
  certificado: string;
}
