/**
 * Flujo "registrar pago" (FEP #251, T4): emite el REC (complemento de pago)
 * para una factura PPD.
 *
 * Une la derivación del pago (numParcialidad / impSaldoInsoluto), la generación
 * del XML del REC, el sellado (CSD local), la validación pre-timbre, el timbre
 * (backend/PAC) y el guardado local, en el mismo orden que `facturar`.
 *
 * Reglas de negocio (nunca derivadas del input del usuario):
 *   - `numParcialidad` = nº de RECs previos + 1.
 *   - `impSaldoAnt` = total de la factura − Σ pagos previos.
 *   - `impSaldoInsoluto` = impSaldoAnt − monto de este pago.
 *   - Sobrepago (monto > saldo) se rechaza con `SobrepagoError`.
 *   - Idempotencia: un `idempotencyKey` por pago evita doble REC del mismo pago.
 */

import type {
  RecInput,
  PagoInput,
  ReceptorInput,
  DoctoRelacionadoInput,
} from './types.js';
import type { FielMaterial } from '../fielProvider.js';
import type { CredencialTipo } from '../../fiel/store.js';
import type { ExtractoContable } from '../cfdi/types.js';
import type { EmitidosStore } from './emitidos-store.js';
import type { IdempotencyStore } from './idempotency.js';
import { buildCredential, emisorFromCredential } from './csd.js';
import { generateRecXml } from './pago-generator.js';
import { sealCfdi } from './seal.js';
import { validarPreTimbre } from './validar.js';
import { procesarCfdiEmitido } from './emitir.js';
import { formatSatFecha } from './facturar.js';

/** Contexto de la factura PPD + pagos previos, para derivar el DoctoRelacionado. */
export interface SaldoPago {
  /** UUID de la factura PPD (IdDocumento del DoctoRelacionado). */
  idDocumento: string;
  /** Total de la factura PPD (importe total a pagar). */
  total: number;
  /** Objeto de impuesto del documento (c_ObjetoImp), para ObjetoImpDR. */
  objetoImpDR: string;
  /** Moneda del documento (MonedaDR). Default MXN. */
  monedaDR?: string;
  /** Montos de los pagos ya registrados para esta factura (RECs previos). */
  pagosPrevios: number[];
}

/** Pago que el usuario quiere registrar (datos del pago, no derivados). */
export interface PagoSolicitud {
  fechaPago: string;
  formaDePagoP: string;
  monedaP: string;
  monto: number;
  numOperacion?: string;
  tipoCambioP?: number;
  equivalenciaDR?: number;
}

/** Estado de la factura PPD que carga el caller (para armar el REC). */
export interface FacturaPpdInfo {
  total: number;
  objetoImpDR: string;
  monedaDR?: string;
  /** Receptor del REC (= receptor de la factura PPD, el cliente que paga). */
  receptor: ReceptorInput;
}

export class SobrepagoError extends Error {
  constructor(monto: number, saldo: number) {
    super(
      `Sobrepago: el monto ${monto.toFixed(2)} excede el saldo insoluto ` +
        `${saldo.toFixed(2)} de la factura.`,
    );
    this.name = 'SobrepagoError';
  }
}

/** Redondea a centavos para evitar residuos de punto flotante en comparaciones. */
function roundCents(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Deriva el `PagoInput` (DoctoRelacionado con numParcialidad, impSaldoAnt,
 * impPagado, impSaldoInsoluto) a partir del total de la factura y los pagos
 * previos. Nunca toma esos importes del usuario. Lanza `SobrepagoError` si el
 * monto excede el saldo insoluto.
 */
export function buildPagoInput(
  saldo: SaldoPago,
  pago: PagoSolicitud,
): PagoInput {
  const saldoAnt = roundCents(
    saldo.total - saldo.pagosPrevios.reduce((sum, m) => sum + m, 0),
  );
  const numParcialidad = saldo.pagosPrevios.length + 1;
  if (roundCents(pago.monto) > saldoAnt) {
    throw new SobrepagoError(pago.monto, saldoAnt);
  }

  const docto: DoctoRelacionadoInput = {
    idDocumento: saldo.idDocumento,
    monedaDR: saldo.monedaDR ?? 'MXN',
    numParcialidad,
    impSaldoAnt: saldoAnt,
    impPagado: roundCents(pago.monto),
    impSaldoInsoluto: roundCents(saldoAnt - pago.monto),
    objetoImpDR: saldo.objetoImpDR,
  };
  if (pago.equivalenciaDR !== undefined) {
    docto.equivalenciaDR = pago.equivalenciaDR;
  }

  const result: PagoInput = {
    fechaPago: pago.fechaPago,
    formaDePagoP: pago.formaDePagoP,
    monedaP: pago.monedaP,
    monto: pago.monto,
    doctosRelacionados: [docto],
  };
  if (pago.tipoCambioP !== undefined) result.tipoCambioP = pago.tipoCambioP;
  if (pago.numOperacion !== undefined) result.numOperacion = pago.numOperacion;

  return result;
}

/** Entrada del flujo de "registrar pago". */
export interface RegistrarPagoInput {
  /** RFC de la e-firma/CSD local a usar (clave del FielProvider). */
  emisorRfc: string;
  /** Régimen fiscal del emisor (no vive en el CSD; lo aporta el contribuyente). */
  emisorRegimenFiscal: string;
  /**
   * Razón social EXACTA del emisor (perfil fiscal), cuando está. Gana sobre el
   * CN del cert (mismo criterio que `facturar`).
   */
  emisorNombre?: string;
  /** UUID de la factura PPD que se está pagando. */
  facturaPpdUuid: string;
  /** El pago a registrar (datos no derivados). */
  pago: PagoSolicitud;
  serie?: string;
  folio?: string;
  exportacion: string;
  lugarExpedicion: string;
  /** Clave de idempotencia por pago (evita doble REC del mismo pago). */
  idempotencyKey?: string;
}

/** Dependencias inyectables (todas) — testeable sin red ni keychain. */
export interface RegistrarPagoDeps {
  loadFiel: (rfc: string, tipo?: CredencialTipo) => Promise<FielMaterial | null>;
  /** Carga el estado de la factura PPD por UUID (total, receptor, objetoImp). */
  loadFacturaPpd: (uuid: string) => Promise<FacturaPpdInfo | null>;
  /** Montos de los pagos ya registrados para la factura (RECs previos). */
  pagosPrevios: (uuid: string) => Promise<number[]>;
  /** Timbra el XML sellado vía backend y devuelve UUID + XML timbrado. */
  stamp: (xmlSellado: string) => Promise<{ uuid: string; xmlTimbrado: string }>;
  emitidosStore: EmitidosStore;
  idempotency: IdempotencyStore;
  /** Asigna Serie+Folio consecutivo (control interno). Default: serie/folio del input. */
  nextFolio?: (emisorRfc: string) => Promise<{ serie: string; folio: string }>;
  now?: () => Date;
}

/** Resultado del flujo. En replay no se re-timbra ni se devuelve el XML. */
export type RegistrarPagoResult =
  | {
      idempotentReplay: false;
      uuid: string;
      xmlTimbrado: string;
      localPath: string;
      extracto: ExtractoContable;
    }
  | {
      idempotentReplay: true;
      uuid: string;
    };

export async function registrarPago(
  input: RegistrarPagoInput,
  deps: RegistrarPagoDeps,
): Promise<RegistrarPagoResult> {
  // Idempotencia: si el key ya fue usado, NO se re-timbra (evita doble REC).
  if (input.idempotencyKey) {
    const prior = await deps.idempotency.get(input.idempotencyKey);
    if (prior) {
      return { idempotentReplay: true, uuid: prior.uuid };
    }
  }

  const factura = await deps.loadFacturaPpd(input.facturaPpdUuid);
  if (!factura) {
    throw new Error(
      `No se encontró la factura PPD ${input.facturaPpdUuid} para registrar el pago.`,
    );
  }

  // El REC firma con el CSD (mismo que la emisión), no la e-firma.
  const material = await deps.loadFiel(input.emisorRfc, 'csd');
  if (!material) {
    throw new Error(
      `No hay CSD registrado para el RFC ${input.emisorRfc}. Carga tu CSD ` +
        `en "Identidad Fiscal" antes de registrar el pago.`,
    );
  }

  const credential = buildCredential(material);
  const { emisor, noCertificado, certificado } = emisorFromCredential(
    credential,
    input.emisorRegimenFiscal,
    input.emisorNombre,
  );

  const saldo: SaldoPago = {
    idDocumento: input.facturaPpdUuid,
    total: factura.total,
    objetoImpDR: factura.objetoImpDR,
    monedaDR: factura.monedaDR,
    pagosPrevios: await deps.pagosPrevios(input.facturaPpdUuid),
  };
  const pago = buildPagoInput(saldo, input.pago);

  const folio = await (deps.nextFolio ?? (async () => ({
    serie: input.serie ?? '',
    folio: input.folio ?? '',
  })))(input.emisorRfc);
  const rec: RecInput = {
    serie: folio.serie,
    folio: folio.folio,
    fecha: formatSatFecha((deps.now ?? (() => new Date()))()),
    exportacion: input.exportacion,
    lugarExpedicion: input.lugarExpedicion,
    emisor,
    receptor: factura.receptor,
    pagos: [pago],
    noCertificado,
    certificado,
  };

  const xmlSinSello = generateRecXml(rec);
  const xmlSellado = sealCfdi(xmlSinSello, credential);

  const errores = validarPreTimbre(xmlSellado, credential);
  if (errores.length > 0) {
    throw new Error(`Validación pre-timbre falló: ${errores.join('; ')}`);
  }

  const { uuid, xmlTimbrado } = await deps.stamp(xmlSellado);

  // Guarda el key → uuid tras timbrar (un retry posterior hace replay, no
  // re-timbra). `total` reusa el campo para registrar el monto del pago.
  if (input.idempotencyKey) {
    await deps.idempotency.set(input.idempotencyKey, {
      uuid,
      total: roundCents(pago.monto),
    });
  }

  const procesado = await procesarCfdiEmitido(xmlTimbrado, deps.emitidosStore);

  return {
    idempotentReplay: false,
    uuid,
    xmlTimbrado,
    localPath: procesado.path,
    extracto: procesado.extracto,
  };
}
