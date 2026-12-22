/**
 * Generador del XML del REC (Recibo Electrónico de Pago, FEP #251, T4).
 *
 * Genera un comprobante `TipoDeComprobante="P"` con el complemento
 * `pago20:Pagos` (namespace `http://www.sat.gob.mx/Pagos20`), conforme al
 * Anexo 20. A diferencia del comprobante de ingreso, el REC:
 *   - no lleva conceptos de ingreso: usa el concepto "Pago" obligatorio
 *     (ClaveProdServ 84111506, ClaveUnidad ACT, ObjetoImp 01);
 *   - fija `SubTotal="0"`, `Total="0"` y `Moneda="XXX"`;
 *   - no lleva FormaPago ni MetodoPago (viven en `pago20:Pago` / `DoctoRelacionado`).
 *
 * El `Sello` va vacío (`""`): `seal.ts` calcula la cadena original (que SÍ
 * incluye el complemento — ver `cadena-origen.ts`) y lo reemplaza.
 */

import { escapeXml, formatAmount, certificadoToBase64 } from './generator.js';
import type {
  RecInput,
  PagoInput,
  DoctoRelacionadoInput,
} from './types.js';

/** ClaveProdServ del concepto "Pago" obligatorio del REC (catálogo c_ClaveProdServ). */
export const PAGO_CLAVE_PROD_SERV = '84111506';
/** ClaveUnidad del concepto "Pago". */
export const PAGO_CLAVE_UNIDAD = 'ACT';
/** ObjetoImp del concepto "Pago" (No objeto de impuesto). */
export const PAGO_OBJETO_IMP = '01';

function renderDoctoRelacionado(d: DoctoRelacionadoInput): string {
  const equivalencia =
    d.equivalenciaDR !== undefined
      ? ` EquivalenciaDR="${formatAmount(d.equivalenciaDR)}"`
      : '';
  return (
    `<pago20:DoctoRelacionado IdDocumento="${escapeXml(d.idDocumento)}"` +
    ` MonedaDR="${escapeXml(d.monedaDR)}"${equivalencia}` +
    ` NumParcialidad="${String(d.numParcialidad)}"` +
    ` ImpSaldoAnt="${formatAmount(d.impSaldoAnt)}"` +
    ` ImpPagado="${formatAmount(d.impPagado)}"` +
    ` ImpSaldoInsoluto="${formatAmount(d.impSaldoInsoluto)}"` +
    ` ObjetoImpDR="${escapeXml(d.objetoImpDR)}"/>`
  );
}

function renderPago(p: PagoInput): string {
  const tipoCambio =
    p.tipoCambioP !== undefined
      ? ` TipoCambioP="${formatAmount(p.tipoCambioP)}"`
      : '';
  const numOperacion =
    p.numOperacion !== undefined
      ? ` NumOperacion="${escapeXml(p.numOperacion)}"`
      : '';
  const doctos = p.doctosRelacionados.map(renderDoctoRelacionado).join('');
  return (
    `<pago20:Pago FechaPago="${escapeXml(p.fechaPago)}"` +
    ` FormaDePagoP="${escapeXml(p.formaDePagoP)}"` +
    ` MonedaP="${escapeXml(p.monedaP)}"${tipoCambio}` +
    ` Monto="${formatAmount(p.monto)}"${numOperacion}>` +
    doctos +
    `</pago20:Pago>`
  );
}

/** Genera el XML del REC (`TipoDeComprobante="P"`) con `Sello=""` (T5 lo reemplaza). */
export function generateRecXml(input: RecInput): string {
  const pagos = input.pagos.map(renderPago).join('');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:pago20="http://www.sat.gob.mx/Pagos20" xsi:schemaLocation="http://www.sat.gob.mx/cfd/4 http://www.sat.gob.mx/sitio_internet/cfd/4/cfdv40.xsd" Version="4.0" Serie="${escapeXml(input.serie)}" Folio="${escapeXml(input.folio)}" Fecha="${escapeXml(input.fecha)}" Sello="" NoCertificado="${escapeXml(input.noCertificado)}" Certificado="${escapeXml(certificadoToBase64(input.certificado))}" SubTotal="0" Moneda="XXX" Total="0" TipoDeComprobante="P" Exportacion="${escapeXml(input.exportacion)}" LugarExpedicion="${escapeXml(input.lugarExpedicion)}">`,
    `<cfdi:Emisor Rfc="${escapeXml(input.emisor.rfc)}" Nombre="${escapeXml(input.emisor.nombre)}" RegimenFiscal="${escapeXml(input.emisor.regimenFiscal)}"/>`,
    `<cfdi:Receptor Rfc="${escapeXml(input.receptor.rfc)}" Nombre="${escapeXml(input.receptor.nombre)}" DomicilioFiscalReceptor="${escapeXml(input.receptor.codigoPostal)}" RegimenFiscalReceptor="${escapeXml(input.receptor.regimenFiscalReceptor)}" UsoCFDI="${escapeXml(input.receptor.usoCfdi)}"/>`,
    `<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="${PAGO_CLAVE_PROD_SERV}" Cantidad="1" ClaveUnidad="${PAGO_CLAVE_UNIDAD}" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="${PAGO_OBJETO_IMP}"/></cfdi:Conceptos>`,
    `<cfdi:Complemento><pago20:Pagos Version="2.0">${pagos}</pago20:Pagos></cfdi:Complemento>`,
    '</cfdi:Comprobante>',
  ].join('');
}
