import { buildCadenaOriginal } from "../../../src/sat/emision/cadena-origen.js";

// REC (TipoDeComprobante "P") mínimo, sin timbre: el complemento pago20:Pagos
// SÍ forma parte de la cadena original del Comprobante (cadenaoriginal_4_0.xslt
// incluye Pagos20.xslt vía el template de `cfdi:Complemento`).
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:pago20="http://www.sat.gob.mx/Pagos20" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" Version="4.0" Serie="P" Folio="1" Fecha="2026-12-22T10:00:00" NoCertificado="00001000000000000001" SubTotal="0" Moneda="XXX" Total="0" TipoDeComprobante="P" Exportacion="01" LugarExpedicion="97000">
  <cfdi:Emisor Rfc="XAXX010101000" Nombre="FINTECIA SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="AAA010101AAA" Nombre="CLIENTE SA DE CV" DomicilioFiscalReceptor="97000" RegimenFiscalReceptor="601" UsoCFDI="G03"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="01"/>
  </cfdi:Conceptos>
  <cfdi:Complemento>
    <pago20:Pagos Version="2.0">
      <pago20:Pago FechaPago="2026-12-22T10:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="5000.00">
        <pago20:DoctoRelacionado IdDocumento="AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE" MonedaDR="MXN" NumParcialidad="1" ImpSaldoAnt="10000.00" ImpPagado="5000.00" ImpSaldoInsoluto="5000.00" ObjetoImpDR="02"/>
      </pago20:Pago>
    </pago20:Pagos>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

// Cadena derivada A MANO del cadenaoriginal_4_0.xslt + Pagos20.xslt oficiales.
const GOLDEN =
  "||4.0|P|1|2026-12-22T10:00:00|00001000000000000001|0|XXX|0|P|01|97000|" +
  "XAXX010101000|FINTECIA SA DE CV|601|" +
  "AAA010101AAA|CLIENTE SA DE CV|97000|601|G03|" +
  "84111506|1|ACT|Pago|0|0|01|" +
  "2.0|2026-12-22T10:00:00|03|MXN|5000.00|" +
  "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE|MXN|1|10000.00|5000.00|5000.00|02||";

describe("buildCadenaOriginal — REC TipoDeComprobante P (complemento Pagos20)", () => {
  it("incluye el complemento pago20:Pagos en la cadena original", () => {
    expect(buildCadenaOriginal(XML)).toBe(GOLDEN);
  });

  it("empieza y termina con || (misma convención)", () => {
    const co = buildCadenaOriginal(XML);
    expect(co.startsWith("||")).toBe(true);
    expect(co.endsWith("||")).toBe(true);
  });

  it("incluye los campos del DoctoRelacionado en el orden del XSLT", () => {
    const co = buildCadenaOriginal(XML);
    expect(co).toContain(
      "|AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE|MXN|1|10000.00|5000.00|5000.00|02|",
    );
  });

  it("omite TipoCambioP/EquivalenciaDR ausentes (opcionales)", () => {
    const co = buildCadenaOriginal(XML);
    // MonedaP va directo a Monto (sin TipoCambioP intermedio).
    expect(co).toContain("|MXN|5000.00|");
  });

  it("emite TipoCambioP y EquivalenciaDR cuando están presentes", () => {
    const xml = XML.replace(
      'MonedaP="MXN" Monto="5000.00"',
      'MonedaP="USD" TipoCambioP="20.50" Monto="5000.00"',
    ).replace(
      'MonedaDR="MXN" NumParcialidad="1"',
      'MonedaDR="MXN" EquivalenciaDR="20.50" NumParcialidad="1"',
    );
    const co = buildCadenaOriginal(xml);
    expect(co).toContain("|USD|20.50|5000.00|");
    expect(co).toContain("|MXN|20.50|1|10000.00|5000.00|5000.00|02|");
  });

  it("NO incluye el Sello/Certificado aunque estén en el XML", () => {
    const xml = XML.replace(
      'Version="4.0"',
      'Version="4.0" Sello="firma-falsa" Certificado="MIIBfalso"',
    );
    const co = buildCadenaOriginal(xml);
    expect(co).not.toContain("firma-falsa");
    expect(co).not.toContain("MIIBfalso");
    expect(co).toBe(GOLDEN);
  });
});
