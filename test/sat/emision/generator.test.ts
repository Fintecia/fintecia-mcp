import {
  escapeXml,
  formatAmount,
  formatTasa,
  certificadoToBase64,
  conceptoImporte,
  generateCfdiXml,
} from "../../../src/sat/emision/generator.js";
import type { FacturaInput } from "../../../src/sat/emision/types.js";
import { readFileSync } from "node:fs";
import path from "node:path";

const input: FacturaInput = {
  serie: "A",
  folio: "1",
  fecha: "2026-12-02T12:00:00",
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  exportacion: "01",
  lugarExpedicion: "97000",
  emisor: {
    rfc: "XAXX010101000",
    nombre: "FINTECIA SA DE CV",
    regimenFiscal: "601",
  },
  receptor: {
    rfc: "AAA010101AAA",
    nombre: "CLIENTE SA DE CV",
    codigoPostal: "97000",
    regimenFiscalReceptor: "601",
    usoCfdi: "G03",
  },
  conceptos: [
    {
      claveProdServ: "84111500",
      cantidad: 2,
      claveUnidad: "E48",
      descripcion: "Servicio de desarrollo de software",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 2000, importe: 320 },
      ],
    },
  ],
  noCertificado: "00001000000000000001",
  certificado: "-----BEGIN CERTIFICATE-----\nMIIBkTCB+w==\n-----END CERTIFICATE-----",
};

describe("escapeXml", () => {
  it("escapa las 4 entidades XML", () => {
    expect(escapeXml(`a&b<c>"d"`)).toBe("a&amp;b&lt;c&gt;&quot;d&quot;");
  });
});

describe("formatAmount / formatTasa", () => {
  it("formatea montos a 2 decimales", () => {
    expect(formatAmount(1000)).toBe("1000.00");
    expect(formatAmount(123.456)).toBe("123.46");
  });

  it("formatea tasas a 6 decimales", () => {
    expect(formatTasa(0.16)).toBe("0.160000");
  });
});

describe("certificadoToBase64", () => {
  it("quita cabeceras PEM y saltos de línea", () => {
    expect(certificadoToBase64(input.certificado)).toBe("MIIBkTCB+w==");
  });

  it("es idempotente sobre base64 crudo", () => {
    expect(certificadoToBase64("MIIBkTCB+w==")).toBe("MIIBkTCB+w==");
  });
});

describe("conceptoImporte", () => {
  it("es cantidad × valorUnitario", () => {
    expect(conceptoImporte(input.conceptos[0])).toBe(2000);
  });
});

describe("generateCfdiXml (T4)", () => {
  const xml = generateCfdiXml(input);

  it("genera un comprobante ingreso 4.0 con Sello vacío", () => {
    expect(xml).toContain('TipoDeComprobante="I"');
    expect(xml).toContain('Version="4.0"');
    expect(xml).toContain('Sello=""');
    expect(xml).toContain('xmlns:cfdi="http://www.sat.gob.mx/cfd/4"');
  });

  it("calcula SubTotal y Total correctamente", () => {
    // subtotal = 2000, IVA = 320 → total = 2320
    expect(xml).toContain('SubTotal="2000.00"');
    expect(xml).toContain('Total="2320.00"');
    expect(xml).toContain('TotalImpuestosTrasladados="320.00"');
  });

  it("renderiza el traslado con Base = base gravable (no 0)", () => {
    expect(xml).toContain('Base="2000.00"');
    expect(xml).toContain('Impuesto="002"');
    expect(xml).toContain('TipoFactor="Tasa"');
    expect(xml).toContain('TasaOCuota="0.160000"');
    expect(xml).toContain('Importe="320.00"');
  });

  it("normaliza el Certificado a base64 sin cabeceras", () => {
    expect(xml).toContain('Certificado="MIIBkTCB+w=="');
    expect(xml).not.toContain("BEGIN CERTIFICATE");
  });

  it("incluye Emisor/Receptor con los atributos del Anexo 20", () => {
    expect(xml).toContain('RegimenFiscal="601"');
    expect(xml).toContain('DomicilioFiscalReceptor="97000"');
    expect(xml).toContain('UsoCFDI="G03"');
  });

  it("escapa caracteres especiales en descripción", () => {
    const con = {
      ...input,
      conceptos: [
        { ...input.conceptos[0], descripcion: 'A & B <C> "D"', traslados: [] },
      ],
    };
    const out = generateCfdiXml(con);
    expect(out).toContain("A &amp; B &lt;C&gt; &quot;D&quot;");
  });

  it("omite TasaOCuota para traslados Exento", () => {
    const con: FacturaInput = {
      ...input,
      conceptos: [
        {
          ...input.conceptos[0],
          traslados: [
            { impuesto: "002", tipoFactor: "Exento", tasaOCuota: null, base: 0, importe: 0 },
          ],
        },
      ],
    };
    const out = generateCfdiXml(con);
    expect(out).toContain('TipoFactor="Exento"');
    expect(out).not.toContain('TasaOCuota="0.000000"');
  });

  it("agrega traslados a nivel comprobante sumando base", () => {
    const con: FacturaInput = {
      ...input,
      conceptos: [
        {
          ...input.conceptos[0],
          traslados: [
            { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
          ],
        },
        {
          ...input.conceptos[0],
          traslados: [
            { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
          ],
        },
      ],
    };
    const out = generateCfdiXml(con);
    // base agregada = 2000, importe agregado = 320
    expect(out).toContain('Base="2000.00"');
    expect(out).toContain('Importe="320.00"');
    expect(out).toContain('TotalImpuestosTrasladados="320.00"');
  });

  it("renderiza una retención (ISR) y la resta del Total (FEP #251)", () => {
    const con: FacturaInput = {
      ...input,
      conceptos: [
        {
          ...input.conceptos[0],
          retenciones: [
            { impuesto: "001", tipoFactor: "Tasa", tasaOCuota: 0.1, base: 2000, importe: 200 },
          ],
        },
      ],
    };
    const out = generateCfdiXml(con);
    expect(out).toContain(
      '<cfdi:Retencion Base="2000.00" Impuesto="001" TipoFactor="Tasa" TasaOCuota="0.100000" Importe="200.00"/>',
    );
    expect(out).toContain('TotalImpuestosRetenidos="200.00"');
    expect(out).toContain('Total="2120.00"'); // 2000 + 320 (IVA) - 200 (ISR)
  });

  describe("informacionGlobal (FEP #267, S1)", () => {
    const globalInput: FacturaInput = {
      ...input,
      receptor: {
        rfc: "XAXX010101000",
        nombre: "PUBLICO EN GENERAL",
        codigoPostal: "97000",
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      informacionGlobal: { periodicidad: "05", meses: "01", año: "2026" },
    };

    it("renderiza <cfdi:InformacionGlobal/> como PRIMER hijo de Comprobante", () => {
      const out = generateCfdiXml(globalInput);
      expect(out).toContain(
        '<cfdi:InformacionGlobal Periodicidad="05" Meses="01" Año="2026"/>',
      );
      // Primer hijo: entre el cierre del tag Comprobante y <cfdi:Emisor>.
      const idxInfo = out.indexOf("<cfdi:InformacionGlobal");
      const idxEmisor = out.indexOf("<cfdi:Emisor");
      expect(idxInfo).toBeGreaterThan(-1);
      expect(idxEmisor).toBeGreaterThan(idxInfo);
    });

    it("serializa Meses como UN único código de 2 dígitos (no lista)", () => {
      const out = generateCfdiXml(globalInput);
      expect(out).toContain('Meses="01"');
      expect(out).not.toContain('Meses="01 ');
    });

    it("no emite el nodo cuando informacionGlobal está ausente", () => {
      const out = generateCfdiXml(input);
      expect(out).not.toContain("InformacionGlobal");
    });

    it("golden XML byte a byte (S4, factura global bimestral)", () => {
      const goldenInput: FacturaInput = {
        serie: "A",
        folio: "1",
        fecha: "2026-12-02T12:00:00",
        formaPago: "03",
        metodoPago: "PUE",
        moneda: "MXN",
        exportacion: "01",
        lugarExpedicion: "97000",
        emisor: { rfc: "XAXX010101000", nombre: "FINTECIA SA DE CV", regimenFiscal: "621" },
        receptor: {
          rfc: "XAXX010101000",
          nombre: "PUBLICO EN GENERAL",
          codigoPostal: "97000",
          regimenFiscalReceptor: "616",
          usoCfdi: "S01",
        },
        conceptos: [
          {
            claveProdServ: "84111500",
            cantidad: 2,
            claveUnidad: "E48",
            descripcion: "Venta al publico en general",
            valorUnitario: 1000,
            objetoImp: "02",
            traslados: [
              { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 2000, importe: 320 },
            ],
          },
        ],
        noCertificado: "00001000000000000001",
        certificado: "-----BEGIN CERTIFICATE-----\nMIIBkTCB+w==\n-----END CERTIFICATE-----",
        informacionGlobal: { periodicidad: "05", meses: "13", año: "2026" },
      };
      const expected = readFileSync(
        path.resolve(process.cwd(), "test/fixtures/cfdi-global-40.xml"),
        "utf8",
      );
      expect(generateCfdiXml(goldenInput)).toBe(expected);
    });
  });
});
