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
 * Cobertura:
 * - Comprobante de ingreso (I) y de pago (P) con su base (atributos + Emisor +
 *   Receptor + Conceptos + Impuestos).
 * - Complemento `pago20:Pagos` del REC: el `cadenaoriginal_4_0.xslt` oficial
 *   SÍ incluye el complemento vía `<xsl:apply-templates select="./cfdi:Complemento"/>`
 *   + el include de `Pagos20.xslt`. Acá se re-implementa ese tramo.
 * Los demás complementos (Nómina, CartaPorte, …) e InformacionGlobal NO se
 * cubren — si aparecieran, su cadena quedaría fuera y el sello sería incorrecto.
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

  // InformacionGlobal (FEP #267) — va entre los atributos de Comprobante (tras
  // Confirmacion) y CfdiRelacionados, en el orden exacto del XSLT oficial.
  // Atributos Requerido en orden: Periodicidad → Meses → Año.
  const informacionGlobal = c["cfdi:InformacionGlobal"] || c["InformacionGlobal"];
  if (informacionGlobal) {
    req(fields, informacionGlobal["@_Periodicidad"]);
    req(fields, informacionGlobal["@_Meses"]);
    req(fields, informacionGlobal["@_Año"]);
  }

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

  // Complemento — pago20:Pagos (REC "P"). El complemento SÍ entra en la cadena
  // original (cadenaoriginal_4_0.xslt incluye Pagos20.xslt). Solo se procesa el
  // complemento de pagos; el resto (nómina, CartaPorte, tfd…) queda fuera.
  const complemento = c["cfdi:Complemento"] || c["Complemento"];
  const pagosNode = toArray(
    complemento?.["pago20:Pagos"] || complemento?.["Pagos"],
  );
  for (const pagos of pagosNode) {
    req(fields, pagos["@_Version"]);

    // pago20:Totales (opcional).
    const totalesList = toArray(pagos["pago20:Totales"] || pagos["Totales"]);
    for (const t of totalesList) {
      opt(fields, t["@_TotalRetencionesIVA"]);
      opt(fields, t["@_TotalRetencionesISR"]);
      opt(fields, t["@_TotalRetencionesIEPS"]);
      opt(fields, t["@_TotalTrasladosBaseIVA16"]);
      opt(fields, t["@_TotalTrasladosImpuestoIVA16"]);
      opt(fields, t["@_TotalTrasladosBaseIVA8"]);
      opt(fields, t["@_TotalTrasladosImpuestoIVA8"]);
      opt(fields, t["@_TotalTrasladosBaseIVA0"]);
      opt(fields, t["@_TotalTrasladosImpuestoIVA0"]);
      opt(fields, t["@_TotalTrasladosBaseIVAExento"]);
      req(fields, t["@_MontoTotalPagos"]);
    }

    // pago20:Pago.
    const pagosList = toArray(pagos["pago20:Pago"] || pagos["Pago"]);
    for (const pago of pagosList) {
      req(fields, pago["@_FechaPago"]);
      req(fields, pago["@_FormaDePagoP"]);
      req(fields, pago["@_MonedaP"]);
      opt(fields, pago["@_TipoCambioP"]);
      req(fields, pago["@_Monto"]);
      opt(fields, pago["@_NumOperacion"]);
      opt(fields, pago["@_RfcEmisorCtaOrd"]);
      opt(fields, pago["@_NomBancoOrdExt"]);
      opt(fields, pago["@_CtaOrdenante"]);
      opt(fields, pago["@_RfcEmisorCtaBen"]);
      opt(fields, pago["@_CtaBeneficiario"]);
      opt(fields, pago["@_TipoCadPago"]);
      opt(fields, pago["@_CertPago"]);
      opt(fields, pago["@_CadPago"]);
      opt(fields, pago["@_SelloPago"]);

      // pago20:DoctoRelacionado.
      const doctos = toArray(
        pago["pago20:DoctoRelacionado"] || pago["DoctoRelacionado"],
      );
      for (const d of doctos) {
        req(fields, d["@_IdDocumento"]);
        opt(fields, d["@_Serie"]);
        opt(fields, d["@_Folio"]);
        req(fields, d["@_MonedaDR"]);
        opt(fields, d["@_EquivalenciaDR"]);
        req(fields, d["@_NumParcialidad"]);
        req(fields, d["@_ImpSaldoAnt"]);
        req(fields, d["@_ImpPagado"]);
        req(fields, d["@_ImpSaldoInsoluto"]);
        req(fields, d["@_ObjetoImpDR"]);

        // pago20:ImpuestosDR (RetencionesDR / TrasladosDR).
        const impDR = d["pago20:ImpuestosDR"] || d["ImpuestosDR"];
        const retDR = toArray(
          impDR?.["pago20:RetencionesDR"]?.["pago20:RetencionDR"] ||
            impDR?.["RetencionesDR"]?.["RetencionDR"],
        );
        for (const r of retDR) {
          req(fields, r["@_BaseDR"]);
          req(fields, r["@_ImpuestoDR"]);
          req(fields, r["@_TipoFactorDR"]);
          req(fields, r["@_TasaOCuotaDR"]);
          req(fields, r["@_ImporteDR"]);
        }
        const trasDR = toArray(
          impDR?.["pago20:TrasladosDR"]?.["pago20:TrasladoDR"] ||
            impDR?.["TrasladosDR"]?.["TrasladoDR"],
        );
        for (const t of trasDR) {
          req(fields, t["@_BaseDR"]);
          req(fields, t["@_ImpuestoDR"]);
          req(fields, t["@_TipoFactorDR"]);
          opt(fields, t["@_TasaOCuotaDR"]);
          opt(fields, t["@_ImporteDR"]);
        }
      }

      // pago20:ImpuestosP (RetencionesP / TrasladosP).
      const impP = pago["pago20:ImpuestosP"] || pago["ImpuestosP"];
      const retP = toArray(
        impP?.["pago20:RetencionesP"]?.["pago20:RetencionP"] ||
          impP?.["RetencionesP"]?.["RetencionP"],
      );
      for (const r of retP) {
        req(fields, r["@_ImpuestoP"]);
        req(fields, r["@_ImporteP"]);
      }
      const trasP = toArray(
        impP?.["pago20:TrasladosP"]?.["pago20:TrasladoP"] ||
          impP?.["TrasladosP"]?.["TrasladoP"],
      );
      for (const t of trasP) {
        req(fields, t["@_BaseP"]);
        req(fields, t["@_ImpuestoP"]);
        req(fields, t["@_TipoFactorP"]);
        opt(fields, t["@_TasaOCuotaP"]);
        opt(fields, t["@_ImporteP"]);
      }
    }
  }

  return `||${fields.join("|")}||`;
}
