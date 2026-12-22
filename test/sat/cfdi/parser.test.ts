import { readFileSync } from "node:fs";
import path from "node:path";
import { parseCfdiXml } from "../../../src/sat/cfdi/parser.js";

const FIXTURES = path.resolve("test/fixtures");

function load(base: string): { xml: string; golden: unknown } {
  const xml = readFileSync(path.join(FIXTURES, `${base}.xml`), "utf8");
  const golden = JSON.parse(readFileSync(path.join(FIXTURES, `${base}.golden.json`), "utf8"));
  return { xml, golden };
}

/**
 * A1 — byte-equivalence invariant. The MCP parser must produce the exact same
 * `CfdiData` as the backend `parseCfdiXml` (functions/src/cfdi/cfdiParser.ts)
 * for the same XML, so `cfdiToEntry` derives identical journal entries.
 * The `.golden.json` files were derived by running the BACKEND parser over the
 * same fixture XML (see `derive-golden.cjs` in the parent task notes).
 */
describe("parseCfdiXml byte-equivalence (A1)", () => {
  for (const base of ["cfdi-ingreso-40", "cfdi-nomina-40", "cfdi-pago-40"]) {
    it(`matches the backend golden for ${base}`, () => {
      const { xml, golden } = load(base);
      expect(parseCfdiXml(xml)).toEqual(golden);
    });

    it(`is byte-stable (JSON.stringify) for ${base}`, () => {
      const { xml, golden } = load(base);
      expect(JSON.stringify(parseCfdiXml(xml))).toBe(JSON.stringify(golden));
    });
  }

  it("throws on missing Comprobante element", () => {
    expect(() => parseCfdiXml(`<?xml version="1.0"?><Root></Root>`)).toThrow(
      "Invalid CFDI XML: missing Comprobante element",
    );
  });

  it("throws on missing TimbreFiscalDigital", () => {
    const xml = `<?xml version="1.0"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2024-01-15T10:30:00" SubTotal="0" Total="0" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="XAXX010101000" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="AAA010101AAA"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ClaveUnidad="H87" Descripcion="Test" ValorUnitario="0" Importe="0"/>
  </cfdi:Conceptos>
</cfdi:Comprobante>`;
    expect(() => parseCfdiXml(xml)).toThrow(
      "Invalid CFDI XML: missing TimbreFiscalDigital",
    );
  });
});

/**
 * Tax-line enrichment (mirrors the backend's `parseTrasladados` /
 * `parseRetenciones`). Each `TaxLine` must carry `base` (parseFloat),
 * `tipoFactor` (string), and `tasaOCuota` (parseFloat, null for `Exento` or
 * absent) so the extract stays byte-equivalent to the backend.
 */
describe("parseCfdiXml tax-line enrichment", () => {
  it("emits base/tipoFactor/tasaOCuota on every traslado", () => {
    const { xml } = load("cfdi-ingreso-40");
    const cfdi = parseCfdiXml(xml);
    expect(cfdi.trasladados).toEqual([
      { impuesto: "002", importe: 320, base: 2000, tipoFactor: "Tasa", tasaOCuota: 0.16 },
      { impuesto: "003", importe: 51.2, base: 320, tipoFactor: "Tasa", tasaOCuota: 0.16 },
    ]);
  });

  it("emits base/tipoFactor/tasaOCuota on every retencion", () => {
    const { xml } = load("cfdi-ingreso-40");
    const cfdi = parseCfdiXml(xml);
    expect(cfdi.retenciones).toEqual([
      { impuesto: "001", importe: 200, base: 2000, tipoFactor: "Tasa", tasaOCuota: 0.1 },
    ]);
  });

  it("maps an Exento traslado to tasaOCuota: null", () => {
    const xml = `<?xml version="1.0"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="2024-01-15T10:30:00" SubTotal="100" Total="100" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="XAXX010101000" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="AAA010101AAA"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ClaveUnidad="H87" Descripcion="Test" ValorUnitario="100" Importe="100" ObjetoImp="02"/>
  </cfdi:Conceptos>
  <cfdi:Impuestos>
    <cfdi:Traslados>
      <cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Exento" Importe="0"/>
    </cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital UUID="00000000-0000-0000-0000-000000000000" FechaTimbrado="2024-01-15T10:30:01" RfcProvCertif="CVD100101TFD"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
    expect(parseCfdiXml(xml).trasladados).toEqual([
      { impuesto: "002", importe: 0, base: 100, tipoFactor: "Exento", tasaOCuota: null },
    ]);
  });

  it("maps an absent TasaOCuota to tasaOCuota: null", () => {
    const xml = `<?xml version="1.0"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="2024-01-15T10:30:00" SubTotal="100" Total="100" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="XAXX010101000" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="AAA010101AAA"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ClaveUnidad="H87" Descripcion="Test" ValorUnitario="100" Importe="100" ObjetoImp="02"/>
  </cfdi:Conceptos>
  <cfdi:Impuestos>
    <cfdi:Traslados>
      <cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" Importe="16"/>
    </cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital UUID="00000000-0000-0000-0000-000000000000" FechaTimbrado="2024-01-15T10:30:01" RfcProvCertif="CVD100101TFD"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
    expect(parseCfdiXml(xml).trasladados).toEqual([
      { impuesto: "002", importe: 16, base: 100, tipoFactor: "Tasa", tasaOCuota: null },
    ]);
  });
});
