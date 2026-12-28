import { readFileSync } from "node:fs";
import path from "node:path";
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

function readFixture(name: string): string {
  return readFileSync(path.resolve(process.cwd(), "test/fixtures", name), "utf8");
}

describe("buildCadenaOriginal (T5, TS puro)", () => {
  it("produce la cadena original exacta del XSLT (caso ingreso V1)", () => {
    expect(buildCadenaOriginal(XML)).toBe(GOLDEN);
  });

  it("empieza con || y termina con ||", () => {
    const co = buildCadenaOriginal(XML);
    expect(co.startsWith("||")).toBe(true);
    expect(co.endsWith("||")).toBe(true);
  });

  it("NO incluye el Sello ni el Certificado, aunque estén en el XML", () => {
    const xml = XML.replace(
      'Version="4.0"',
      'Version="4.0" Sello="firma-falsa" Certificado="MIIBfalso"',
    );
    const co = buildCadenaOriginal(xml);
    expect(co).not.toContain("firma-falsa");
    expect(co).not.toContain("MIIBfalso");
    // La cadena queda idéntica: Sello/Certificado no forman parte de ella.
    expect(co).toBe(GOLDEN);
  });

  it("lanza si falta el Comprobante", () => {
    expect(() => buildCadenaOriginal("<a/>")).toThrow(/Comprobante/);
  });

  it("lanza con XML vacío", () => {
    expect(() => buildCadenaOriginal("")).toThrow(/Comprobante/);
  });

  it("lanza con entrada que no es XML", () => {
    expect(() => buildCadenaOriginal("esto no es xml")).toThrow(/Comprobante/);
  });

  it("omite atributos opcionales ausentes (sin doble pipe vacío)", () => {
    const xml = XML.replace(' Serie="A"', "").replace(' Folio="1"', "");
    const co = buildCadenaOriginal(xml);
    // Serie y Folio ausentes → la cadena arranca igual en Version y salta a Fecha.
    expect(co.startsWith("||4.0|2026-12-02T12:00:00|")).toBe(true);
  });

  it("normaliza whitespace en los valores (normalize-space)", () => {
    const xml = XML.replace(
      'Nombre="FINTECIA"',
      'Nombre="  FINTECIA   SA\nDE\tCV  "',
    );
    const co = buildCadenaOriginal(xml);
    expect(co).toContain("|FINTECIA SA DE CV|");
  });
});

describe("buildCadenaOriginal — referencia independiente (CryptoSys FirmaSAT)", () => {
  // cfdv40-min.xml + su cadena original fueron confirmados por CryptoSys contra
  // el XSLT oficial del SAT con software XSLT independiente. Es el cross-check
  // externo de nuestra re-implementación (no deriva de nuestra lectura del XSLT).
  const xml = readFixture("cfdv40-min.xml");
  const reference = readFixture("cfdv40-min-cadena.txt");

  it("reproduce byte a byte la cadena original confirmada por el SAT", () => {
    expect(buildCadenaOriginal(xml)).toBe(reference);
  });
});

describe("buildCadenaOriginal — InformacionGlobal (FEP #267, S2)", () => {
  // Nodo InformacionGlobal como PRIMER hijo de Comprobante (orden del XSD).
  const XML_GLOBAL = XML.replace(
    '>\n  <cfdi:Emisor',
    `>\n  <cfdi:InformacionGlobal Periodicidad="05" Meses="01" Año="2026"/>\n  <cfdi:Emisor`,
  );
  it("incluye InformacionGlobal entre Comprobante y Emisor, orden Periodicidad→Meses→Año", () => {
    const co = buildCadenaOriginal(XML_GLOBAL);
    // Tras Comprobante (LugarExpedicion="97000") y ANTES del Emisor (XAXX...).
    expect(co).toContain("97000|05|01|2026|XAXX010101000|");
  });

  it("coincide con el golden derivado del XSLT oficial", () => {
    const co = buildCadenaOriginal(XML_GLOBAL);
    const expected =
      "||4.0|A|1|2026-12-02T12:00:00|03|00001000000000000001|2000.00|MXN|2320.00|I|01|PUE|97000|" +
      "05|01|2026|" +
      "XAXX010101000|FINTECIA|601|" +
      "AAA010101AAA|CLIENTE|97000|601|G03|" +
      "84111500|1.00|E48|Servicio|2000.00|2000.00|02|" +
      "2000.00|002|Tasa|0.160000|320.00|" +
      "2000.00|002|Tasa|0.160000|320.00|320.00||";
    expect(co).toBe(expected);
  });

  it("la cadena SIN InformacionGlobal queda idéntica a la original (nodo ausente no emite campos)", () => {
    expect(buildCadenaOriginal(XML)).toBe(GOLDEN);
  });
});

describe("buildCadenaOriginal — InformacionGlobal, oráculo XSLT (FEP #267, S4)", () => {
  // Golden derivado del XSLT oficial del SAT (cadenaoriginal_4_0.xslt): el
  // apply-templates de cfdi:InformacionGlobal va después de los atributos de
  // Comprobante y antes de CfdiRelacionados, con orden Periodicidad→Meses→Año.
  // Es el cross-check externo de la posición del nodo (mismo patrón que
  // cfdv40-min.xml → CryptoSys FirmaSAT).
  const xml = readFixture("cfdi-global-40.xml");
  const reference = readFixture("cfdi-global-40-cadena.txt");

  it("reproduce byte a byte la cadena original con InformacionGlobal", () => {
    expect(buildCadenaOriginal(xml)).toBe(reference);
  });
});

describe("buildCadenaOriginal — casos ricos (retenciones, multi-concepto, relacionados)", () => {
  const xml = readFixture("cfdi-ingreso-40.xml");

  it("reproduce la cadena del fixture con retención, 2 conceptos y CfdiRelacionados", () => {
    const expected =
      "||4.0|A|12345|2024-01-15T10:30:00|01||2000.00|200.00|MXN|1.00|2171.20|I|01|PUE|06600|" +
      "04|11111111-1111-1111-1111-111111111111|22222222-2222-2222-2222-222222222222|" +
      "XAXX010101000|EMISOR TEST SA DE CV|601|" +
      "AAA010101AAA|RECEPTOR TEST SA DE CV|06600|601|G03|" +
      "01010101|2|H87|Servicio de consultoria|1000.00|2000.00|02|" +
      "2000.00|002|Tasa|0.160000|320.00|" +
      "2000.00|001|Tasa|0.100000|200.00|" +
      "43211600|1|H87|Equipo de computo|0.00|0.00|01|" +
      "001|200.00|200.00|" +
      "2000.00|002|Tasa|0.160000|320.00|" +
      "320.00|003|Tasa|0.160000|51.20|" +
      "371.20||";
    expect(buildCadenaOriginal(xml)).toBe(expected);
  });
});
