/**
 * Cadena original del CFDI 4.0 (FEP #220, T5) — re-implementación pura en TS.
 *
 * Re-implementa la lógica del XSLT oficial del SAT
 * (`cadenaoriginal_4_0.xslt` + `utilerias.xslt`) SIN Saxon-B ni Java, porque no
 * podemos garantizar que el usuario tenga JVM en su desktop.
 *
 * Convención exacta (del XSLT):
 * - Cada campo presente emite `|normalize-space(valor)`.
 * - `Requerido` emite SIEMPRE; `Opcional` emite solo si el atributo está presente.
 * - El todo se envuelve: `||` + `campos.join("|")` + `||`.
 * - `Sello` y `Certificado` NO forman parte de la cadena original.
 *
 * Cobertura V1: comprobante de ingreso SIN complemento ni CfdiRelacionados ni
 * InformacionGlobal. Los complementos fiscales (Pagos, Nómina, CartaPorte…)
 * NO se cubren — si aparecieran, su cadena quedaría fuera y el sello sería
 * incorrecto. Fuera de scope V1.
 */

import { XMLParser } from "fast-xml-parser";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  allowBooleanAttributes: true,
  parseAttributeValue: false, // mantiene los valores de atributo como string
  trimValues: false, // normalizo yo con normalize-space (no confiar en el parser)
});

/** Equivalente a XSLT `normalize-space`: trim + colapsar runs de whitespace. */
function normalizeSpace(value: string): string {
  return value.replace(/[ \t\r\n]+/g, " ").trim();
}

/** `Requerido`: emite el valor siempre (vacio si el atributo falta). */
function req(fields: string[], value: string | undefined): void {
  fields.push(value === undefined ? "" : normalizeSpace(value));
}

/** `Opcional`: emite solo si el atributo está presente y no vacío. */
function opt(fields: string[], value: string | undefined): void {
  if (value !== undefined && value !== "") {
    fields.push(normalizeSpace(value));
  }
}

/** fast-xml-parser devuelve array para múltiples hijos, objeto para uno solo. */
function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Cadena original del CFDI 4.0 (ingreso, V1). Devuelve el string que se firma
 * con el CSD para producir el `Sello`.
 */
export function buildCadenaOriginal(xml: string): string {
  const parsed = parser.parse(xml);
  const c = parsed["cfdi:Comprobante"] || parsed["Comprobante"];
  if (!c) {
    throw new Error("Invalid CFDI XML: missing Comprobante element");
  }

  const fields: string[] = [];

  // Comprobante (orden fijo del XSLT).
  req(fields, c["@_Version"]);
  opt(fields, c["@_Serie"]);
  opt(fields, c["@_Folio"]);
  req(fields, c["@_Fecha"]);
  opt(fields, c["@_FormaPago"]);
  req(fields, c["@_NoCertificado"]);
  opt(fields, c["@_CondicionesDePago"]);
  req(fields, c["@_SubTotal"]);
  opt(fields, c["@_Descuento"]);
  req(fields, c["@_Moneda"]);
  opt(fields, c["@_TipoCambio"]);
  req(fields, c["@_Total"]);
  req(fields, c["@_TipoDeComprobante"]);
  req(fields, c["@_Exportacion"]);
  opt(fields, c["@_MetodoPago"]);
  req(fields, c["@_LugarExpedicion"]);
  opt(fields, c["@_Confirmacion"]);

  // CfdiRelacionados (antes de Emisor, según el XSLT).
  const relacionados = toArray(
    c["cfdi:CfdiRelacionados"] || c["CfdiRelacionados"],
  );
  for (const rel of relacionados) {
    req(fields, rel["@_TipoRelacion"]);
    const relUuids = toArray(
      rel["cfdi:CfdiRelacionado"] || rel["CfdiRelacionado"],
    );
    for (const u of relUuids) {
      req(fields, u["@_UUID"]);
    }
  }

  // Emisor.
  const emisor = c["cfdi:Emisor"] || c["Emisor"];
  req(fields, emisor?.["@_Rfc"]);
  req(fields, emisor?.["@_Nombre"]);
  req(fields, emisor?.["@_RegimenFiscal"]);
  opt(fields, emisor?.["@_FacAtrAdquirente"]);

  // Receptor.
  const receptor = c["cfdi:Receptor"] || c["Receptor"];
  req(fields, receptor?.["@_Rfc"]);
  req(fields, receptor?.["@_Nombre"]);
  req(fields, receptor?.["@_DomicilioFiscalReceptor"]);
  opt(fields, receptor?.["@_ResidenciaFiscal"]);
  opt(fields, receptor?.["@_NumRegIdTrib"]);
  req(fields, receptor?.["@_RegimenFiscalReceptor"]);
  req(fields, receptor?.["@_UsoCFDI"]);

  // Conceptos.
  const conceptosNode = c["cfdi:Conceptos"] || c["Conceptos"];
  const conceptos = toArray(
    conceptosNode?.["cfdi:Concepto"] || conceptosNode?.["Concepto"],
  );
  for (const co of conceptos) {
    req(fields, co["@_ClaveProdServ"]);
    opt(fields, co["@_NoIdentificacion"]);
    req(fields, co["@_Cantidad"]);
    req(fields, co["@_ClaveUnidad"]);
    opt(fields, co["@_Unidad"]);
    req(fields, co["@_Descripcion"]);
    req(fields, co["@_ValorUnitario"]);
    req(fields, co["@_Importe"]);
    opt(fields, co["@_Descuento"]);
    req(fields, co["@_ObjetoImp"]);

    const coImpuestos = co["cfdi:Impuestos"] || co["Impuestos"];
    const coTraslados = toArray(
      coImpuestos?.["cfdi:Traslados"]?.["cfdi:Traslado"] ||
        coImpuestos?.["Traslados"]?.["Traslado"],
    );
    for (const t of coTraslados) {
      req(fields, t["@_Base"]);
      req(fields, t["@_Impuesto"]);
      req(fields, t["@_TipoFactor"]);
      opt(fields, t["@_TasaOCuota"]);
      opt(fields, t["@_Importe"]);
    }
    const coRetenciones = toArray(
      coImpuestos?.["cfdi:Retenciones"]?.["cfdi:Retencion"] ||
        coImpuestos?.["Retenciones"]?.["Retencion"],
    );
    for (const rt of coRetenciones) {
      req(fields, rt["@_Base"]);
      req(fields, rt["@_Impuesto"]);
      req(fields, rt["@_TipoFactor"]);
      req(fields, rt["@_TasaOCuota"]);
      req(fields, rt["@_Importe"]);
    }
  }

  // Impuestos (totales): retenciones → TotalImpuestosRetenidos → traslados →
  // TotalImpuestosTrasladados (orden del XSLT).
  const impuestos = c["cfdi:Impuestos"] || c["Impuestos"];
  const retTotales = toArray(
    impuestos?.["cfdi:Retenciones"]?.["cfdi:Retencion"] ||
      impuestos?.["Retenciones"]?.["Retencion"],
  );
  for (const rt of retTotales) {
    req(fields, rt["@_Impuesto"]);
    req(fields, rt["@_Importe"]);
  }
  opt(fields, impuestos?.["@_TotalImpuestosRetenidos"]);
  const trasTotales = toArray(
    impuestos?.["cfdi:Traslados"]?.["cfdi:Traslado"] ||
      impuestos?.["Traslados"]?.["Traslado"],
  );
  for (const t of trasTotales) {
    req(fields, t["@_Base"]);
    req(fields, t["@_Impuesto"]);
    req(fields, t["@_TipoFactor"]);
    opt(fields, t["@_TasaOCuota"]);
    opt(fields, t["@_Importe"]);
  }
  opt(fields, impuestos?.["@_TotalImpuestosTrasladados"]);

  return `||${fields.join("|")}||`;
}
