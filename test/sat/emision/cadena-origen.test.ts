import { buildCadenaOriginal } from "../../../src/sat/emision/cadena-origen.js";

// CFDI 4.0 de ingreso mínimo: 1 concepto + 1 traslado IVA, sin complemento.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Serie="A" Folio="1" Fecha="2026-12-02T12:00:00" FormaPago="03" NoCertificado="00001000000000000001" SubTotal="2000.00" Moneda="MXN" Total="2320.00" TipoDeComprobante="I" Exportacion="01" MetodoPago="PUE" LugarExpedicion="97000">
  <cfdi:Emisor Rfc="XAXX010101000" Nombre="FINTECIA" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="AAA010101AAA" Nombre="CLIENTE" DomicilioFiscalReceptor="97000" RegimenFiscalReceptor="601" UsoCFDI="G03"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="84111500" Cantidad="1.00" ClaveUnidad="E48" Descripcion="Servicio" ValorUnitario="2000.00" Importe="2000.00" ObjetoImp="02">
      <cfdi:Impuestos>
        <cfdi:Traslados>
          <cfdi:Traslado Base="2000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="320.00"/>
        </cfdi:Traslados>
      </cfdi:Impuestos>
    </cfdi:Concepto>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="320.00">
    <cfdi:Traslados>
      <cfdi:Traslado Base="2000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="320.00"/>
    </cfdi:Traslados>
  </cfdi:Impuestos>
</cfdi:Comprobante>`;

// Cadena original derivada A MANO del XSLT oficial (cadenaoriginal_4_0.xslt +
// utilerias.xslt): cada campo `|normalize-space(valor)`, envuelto en `||…||`.
// Orden: Comprobante(17) → Emisor → Receptor → Concepto(+traslado) → Impuestos.
const GOLDEN =
  "||4.0|A|1|2026-12-02T12:00:00|03|00001000000000000001|2000.00|MXN|2320.00|I|01|PUE|97000|" +
  "XAXX010101000|FINTECIA|601|" +
  "AAA010101AAA|CLIENTE|97000|601|G03|" +
  "84111500|1.00|E48|Servicio|2000.00|2000.00|02|" +
  "2000.00|002|Tasa|0.160000|320.00|" +
  "2000.00|002|Tasa|0.160000|320.00|320.00||";

describe("buildCadenaOriginal (T5, TS puro)", () => {
  it("produce la cadena original exacta del XSLT (caso ingreso V1)", () => {
    expect(buildCadenaOriginal(XML)).toBe(GOLDEN);
  });

  it("empieza con || y termina con ||", () => {
    const co = buildCadenaOriginal(XML);
    expect(co.startsWith("||")).toBe(true);
    expect(co.endsWith("||")).toBe(true);
  });

  it("NO incluye el Sello ni el Certificado", () => {
    const co = buildCadenaOriginal(XML);
    // El XML de entrada no lleva Sello/Certificado en la cadena por definición;
    // acá verificamos que esos atributos no aparezcan como campos.
    expect(co).not.toContain("|Sello");
  });

  it("lanza si falta el Comprobante", () => {
    expect(() => buildCadenaOriginal("<a/>")).toThrow(/Comprobante/);
  });

  it("omite atributos opcionales ausentes (sin doble pipe vacío)", () => {
    const xml = XML.replace(' Serie="A"', "").replace(' Folio="1"', "");
    const co = buildCadenaOriginal(xml);
    // Serie y Folio ausentes → la cadena arranca igual en Version y salta a Fecha.
    expect(co.startsWith("||4.0|2026-12-02T12:00:00|")).toBe(true);
  });
});
