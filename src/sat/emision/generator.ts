/**
 * Generador del XML del CFDI 4.0 (FEP #220, T4).
 *
 * Construye el XML del comprobante (ingreso) a mano, conforme al Anexo 20. El
 * `Sello` va vacío (`""`): T5 calcula la cadena original y lo reemplaza.
 * `NoCertificado`/`Certificado` vienen del CSD (`.cer`).
 *
 * nodecfdi NO trae builder de XML (solo cadena original + validación), así que
 * este módulo arma el string; T5 usa nodecfdi para firmar.
 */

import type {
  FacturaInput,
  ConceptoInput,
  TrasladoInput,
  InformacionGlobalInput,
} from './types.js';

/** Escapa entidades XML en contenido/atributos. */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Formatea un monto a 2 decimales fijos. */
export function formatAmount(value: number): string {
  return value.toFixed(2);
}

/** Formatea una tasa (fracción) a 6 decimales, como exige el SAT. */
export function formatTasa(value: number): string {
  return value.toFixed(6);
}

/**
 * Normaliza un certificado a la forma que exige el atributo `Certificado` del
 * CFDI: base64 SIN cabeceras PEM ni saltos de línea. Idempotente: si ya viene
 * en base64 crudo (sin cabeceras), solo le quita whitespace.
 */
export function certificadoToBase64(cert: string): string {
  return cert
    .replace(/-----BEGIN CERTIFICATE-----/, '')
    .replace(/-----END CERTIFICATE-----/, '')
    .replace(/\s+/g, '');
}

/** importe de un concepto = cantidad × valorUnitario. */
export function conceptoImporte(c: ConceptoInput): number {
  return c.cantidad * c.valorUnitario;
}/** Suma de traslados de un concepto (0 si no hay). */
export function conceptoImpuestos(c: ConceptoInput): number {
  return (c.traslados ?? []).reduce((sum, t) => sum + t.importe, 0);
}

/** Suma de retenciones de un concepto (0 si no hay). */
export function conceptoRetenciones(c: ConceptoInput): number {
  return (c.retenciones ?? []).reduce((sum, t) => sum + t.importe, 0);
}

/**
 * Nodo `InformacionGlobal` (FEP #267): los 3 atributos son Requerido, en orden
 * Periodicidad → Meses → Año (el mismo que usa el XSLT de la cadena original).
 * `Meses` es un único código de 2 dígitos (el XSD `c_Meses` no es una lista).
 */
function renderInformacionGlobal(ig: InformacionGlobalInput): string {
  return (
    `<cfdi:InformacionGlobal Periodicidad="${escapeXml(ig.periodicidad)}"` +
    ` Meses="${escapeXml(ig.meses)}"` +
    ` Año="${escapeXml(ig.año)}"/>`
  );
}

function renderTraslado(t: TrasladoInput): string {
  const tasa =
    t.tipoFactor === 'Exento'
      ? ''
      : ` TasaOCuota="${formatTasa(t.tasaOCuota ?? 0)}"`;
  return (
    `<cfdi:Traslado Base="${formatAmount(t.base)}"` +
    ` Impuesto="${escapeXml(t.impuesto)}"` +
    ` TipoFactor="${t.tipoFactor}"${tasa}` +
    ` Importe="${formatAmount(t.importe)}"/>`
  );
}

function renderRetencion(t: TrasladoInput): string {
  // La retención SIEMPRE lleva TasaOCuota (el XSLT la exige: req, no opt).
  return (
    `<cfdi:Retencion Base="${formatAmount(t.base)}"` +
    ` Impuesto="${escapeXml(t.impuesto)}"` +
    ` TipoFactor="${t.tipoFactor}"` +
    ` TasaOCuota="${formatTasa(t.tasaOCuota ?? 0)}"` +
    ` Importe="${formatAmount(t.importe)}"/>`
  );
}

function renderConcepto(c: ConceptoInput): string {
  const importe = conceptoImporte(c);
  const traslados = (c.traslados ?? []).map(renderTraslado).join('');
  const retenciones = (c.retenciones ?? []).map(renderRetencion).join('');
  // Concept-level: Traslados PRIMERO, Retenciones después (orden del Anexo 20).
  const parts: string[] = [];
  if (traslados.length > 0) parts.push(`<cfdi:Traslados>${traslados}</cfdi:Traslados>`);
  if (retenciones.length > 0) parts.push(`<cfdi:Retenciones>${retenciones}</cfdi:Retenciones>`);
  const impuestos =
    parts.length > 0 ? `<cfdi:Impuestos>${parts.join('')}</cfdi:Impuestos>` : '';
  return (
    `<cfdi:Concepto ClaveProdServ="${escapeXml(c.claveProdServ)}"` +
    ` Cantidad="${formatAmount(c.cantidad)}"` +
    ` ClaveUnidad="${escapeXml(c.claveUnidad)}"` +
    ` Descripcion="${escapeXml(c.descripcion)}"` +
    ` ValorUnitario="${formatAmount(c.valorUnitario)}"` +
    ` Importe="${formatAmount(importe)}"` +
    ` ObjetoImp="${escapeXml(c.objetoImp)}">${impuestos}</cfdi:Concepto>`
  );
}

interface TrasladoAgg {
  impuesto: string;
  tipoFactor: TrasladoInput['tipoFactor'];
  tasaOCuota: number | null;
  base: number;
  importe: number;
}

/**
 * Agrega los traslados a nivel comprobante. El SAT exige que el resumen agrupe
 * por (Impuesto, TipoFactor, TasaOCuota) sumando base e importe.
 */
function aggregateTraslados(conceptos: ConceptoInput[]): TrasladoAgg[] {
  const map = new Map<string, TrasladoAgg>();
  for (const c of conceptos) {
    for (const t of c.traslados ?? []) {
      const key = `${t.impuesto}|${t.tipoFactor}|${t.tasaOCuota ?? ''}`;
      const agg = map.get(key) ?? {
        impuesto: t.impuesto,
        tipoFactor: t.tipoFactor,
        tasaOCuota: t.tasaOCuota,
        base: 0,
        importe: 0,
      };
      agg.base += t.base;
      agg.importe += t.importe;
      map.set(key, agg);
    }
  }
  return [...map.values()];
}

/**
 * Agrega las retenciones a nivel comprobante (mismo agrupamiento que traslados:
 * por Impuesto|TipoFactor|TasaOCuota).
 */
function aggregateRetenciones(conceptos: ConceptoInput[]): TrasladoAgg[] {
  const map = new Map<string, TrasladoAgg>();
  for (const c of conceptos) {
    for (const t of c.retenciones ?? []) {
      const key = `${t.impuesto}|${t.tipoFactor}|${t.tasaOCuota ?? ''}`;
      const agg = map.get(key) ?? {
        impuesto: t.impuesto,
        tipoFactor: t.tipoFactor,
        tasaOCuota: t.tasaOCuota,
        base: 0,
        importe: 0,
      };
      agg.base += t.base;
      agg.importe += t.importe;
      map.set(key, agg);
    }
  }
  return [...map.values()];
}

/** Genera el XML del CFDI 4.0 (ingreso) con `Sello=""` (T5 lo reemplaza). */
export function generateCfdiXml(input: FacturaInput): string {
  const subtotal = input.conceptos.reduce((sum, c) => sum + conceptoImporte(c), 0);
  const totalImpuestosTrasladados = input.conceptos.reduce(
    (sum, c) => sum + conceptoImpuestos(c),
    0,
  );
  const totalImpuestosRetenidos = input.conceptos.reduce(
    (sum, c) => sum + conceptoRetenciones(c),
    0,
  );
  const total = subtotal + totalImpuestosTrasladados - totalImpuestosRetenidos;

  const conceptos = input.conceptos.map(renderConcepto).join('');

  const trasladosAggs = aggregateTraslados(input.conceptos);
  const traslados = trasladosAggs.map(renderTraslado).join('');
  const retencionesAggs = aggregateRetenciones(input.conceptos);
  const retenciones = retencionesAggs.map(renderRetencion).join('');

  // Comprobante-level: Retenciones PRIMERO, Traslados después (orden del Anexo 20).
  const impuestosParts: string[] = [];
  if (retenciones.length > 0) impuestosParts.push(`<cfdi:Retenciones>${retenciones}</cfdi:Retenciones>`);
  if (traslados.length > 0) impuestosParts.push(`<cfdi:Traslados>${traslados}</cfdi:Traslados>`);
  const retAttr =
    retenciones.length > 0
      ? ` TotalImpuestosRetenidos="${formatAmount(totalImpuestosRetenidos)}"`
      : '';
  const trasAttr =
    traslados.length > 0
      ? ` TotalImpuestosTrasladados="${formatAmount(totalImpuestosTrasladados)}"`
      : '';
  const impuestos =
    impuestosParts.length > 0
      ? `<cfdi:Impuestos${retAttr}${trasAttr}>${impuestosParts.join('')}</cfdi:Impuestos>`
      : '';

  // InformacionGlobal va como PRIMER hijo de Comprobante (orden del XSD), antes
  // de CfdiRelacionados/Emisor. Solo se emite si el input lo trae (factura global).
  const informacionGlobal = input.informacionGlobal
    ? renderInformacionGlobal(input.informacionGlobal)
    : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.sat.gob.mx/cfd/4 http://www.sat.gob.mx/sitio_internet/cfd/4/cfdv40.xsd" Version="4.0" Serie="${escapeXml(input.serie)}" Folio="${escapeXml(input.folio)}" Fecha="${escapeXml(input.fecha)}" Sello="" FormaPago="${escapeXml(input.formaPago)}" NoCertificado="${escapeXml(input.noCertificado)}" Certificado="${escapeXml(certificadoToBase64(input.certificado))}" SubTotal="${formatAmount(subtotal)}" Moneda="${escapeXml(input.moneda)}" Total="${formatAmount(total)}" TipoDeComprobante="I" Exportacion="${escapeXml(input.exportacion)}" MetodoPago="${input.metodoPago}" LugarExpedicion="${escapeXml(input.lugarExpedicion)}">`,
    informacionGlobal,
    `<cfdi:Emisor Rfc="${escapeXml(input.emisor.rfc)}" Nombre="${escapeXml(input.emisor.nombre)}" RegimenFiscal="${escapeXml(input.emisor.regimenFiscal)}"/>`,
    `<cfdi:Receptor Rfc="${escapeXml(input.receptor.rfc)}" Nombre="${escapeXml(input.receptor.nombre)}" DomicilioFiscalReceptor="${escapeXml(input.receptor.codigoPostal)}" RegimenFiscalReceptor="${escapeXml(input.receptor.regimenFiscalReceptor)}" UsoCFDI="${escapeXml(input.receptor.usoCfdi)}"/>`,
    `<cfdi:Conceptos>${conceptos}</cfdi:Conceptos>`,
    impuestos,
    '</cfdi:Comprobante>',
  ]
    .filter(Boolean)
    .join('');
}
