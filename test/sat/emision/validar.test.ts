import { readFileSync } from "node:fs";
import path from "node:path";
import { Credential } from "@nodecfdi/credentials/node";
import { sealCfdi } from "../../../src/sat/emision/seal.js";
import { validarPreTimbre } from "../../../src/sat/emision/validar.js";
import { generateCfdiXml } from "../../../src/sat/emision/generator.js";
import type { FacturaInput } from "../../../src/sat/emision/types.js";

const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);
const credential = Credential.create(CER, KEY, "test-password");

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-12-02T12:00:00" Sello="" FormaPago="03" NoCertificado="00001000000000000001" SubTotal="2000.00" Moneda="MXN" Total="2320.00" TipoDeComprobante="I" Exportacion="01" MetodoPago="PUE" LugarExpedicion="97000">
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

describe("validarPreTimbre (T8)", () => {
  it("un CFDI sellado correctamente pasa sin errores", () => {
    const sealed = sealCfdi(XML, credential);
    expect(validarPreTimbre(sealed, credential)).toEqual([]);
  });

  it("rechaza una entrada sin Comprobante", () => {
    expect(validarPreTimbre("esto no es xml", credential)).toContain(
      "falta el elemento Comprobante",
    );
  });

  it("detecta un campo obligatorio faltante", () => {
    // Sella el XML SIN Moneda (el sello cubre esa cadena), para aislar el check
    // de campo del check de sello.
    const sinMoneda = XML.replace(' Moneda="MXN"', "");
    const sealed = sealCfdi(sinMoneda, credential);
    expect(validarPreTimbre(sealed, credential)).toContain(
      "falta Comprobante.Moneda",
    );
  });

  it("detecta un sello incorrecto (XML manipulado tras sellar)", () => {
    const sealed = sealCfdi(XML, credential);
    const tampered = sealed.replace('Total="2320.00"', 'Total="9999.00"');
    expect(validarPreTimbre(tampered, credential)).toContain(
      "sello no verifica contra la cadena original",
    );
  });

  it("detecta la falta de Sello", () => {
    expect(validarPreTimbre(XML, credential)).toContain("falta Sello");
  });

  it("un CFDI con acentos sella y valida (cadena original en UTF-8)", () => {
    const conAcentos = XML.replace(
      'Descripcion="Servicio"',
      'Descripcion="tecnologías de la información"',
    );
    const sealed = sealCfdi(conAcentos, credential);
    expect(validarPreTimbre(sealed, credential)).toEqual([]);
  });
});

describe("validarPreTimbre — factura global InformacionGlobal (FEP #267, S3)", () => {
  const globalInput: FacturaInput = {
    serie: "A",
    folio: "1",
    fecha: "2026-12-02T12:00:00",
    formaPago: "03",
    metodoPago: "PUE",
    moneda: "MXN",
    exportacion: "01",
    lugarExpedicion: "97000",
    emisor: { rfc: "XAXX010101000", nombre: "FINTECIA", regimenFiscal: "621" },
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
        cantidad: 1,
        claveUnidad: "E48",
        descripcion: "Venta al público en general",
        valorUnitario: 2000,
        objetoImp: "02",
        traslados: [
          { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 2000, importe: 320 },
        ],
      },
    ],
    noCertificado: "00001000000000000001",
    certificado: "MIIBkTCB+w==",
    informacionGlobal: { periodicidad: "04", meses: "12", año: "2026" },
  };

  function erroresGlobal(overrides: Partial<FacturaInput> = {}): string[] {
    const merged = { ...globalInput, ...overrides };
    // Permite "quitar" informacionGlobal con un override explícito a undefined.
    if ("informacionGlobal" in overrides && overrides.informacionGlobal === undefined) {
      delete (merged as { informacionGlobal?: FacturaInput["informacionGlobal"] })
        .informacionGlobal;
    }
    const xml = generateCfdiXml(merged);
    return validarPreTimbre(sealCfdi(xml, credential), credential);
  }

  it("una factura global válida pasa sin errores", () => {
    expect(erroresGlobal()).toEqual([]);
  });

  it("rechaza una global SIN nodo InformacionGlobal (CFDI40130)", () => {
    expect(erroresGlobal({ informacionGlobal: undefined })).toContain(
      "falta InformacionGlobal (CFDI40130)",
    );
  });

  it("rechaza una global con impuestos retenidos (RMF 2.7.1.21)", () => {
    const conRetencion: Partial<FacturaInput> = {
      conceptos: [
        {
          ...globalInput.conceptos[0],
          retenciones: [
            { impuesto: "001", tipoFactor: "Tasa", tasaOCuota: 0.1, base: 2000, importe: 200 },
          ],
        },
      ],
    };
    expect(erroresGlobal(conRetencion)).toContain(
      "factura global no admite impuestos retenidos (RMF 2.7.1.21)",
    );
  });

  it("rechaza InformacionGlobal con Receptor distinto de XAXX010101000", () => {
    expect(
      erroresGlobal({
        receptor: { ...globalInput.receptor, rfc: "AAA010101AAA" },
      }),
    ).toContain("InformacionGlobal exige Receptor XAXX010101000");
  });

  it("rechaza Receptor XAXX010101000 con UsoCFDI distinto de S01", () => {
    expect(
      erroresGlobal({
        receptor: { ...globalInput.receptor, usoCfdi: "G03" },
      }),
    ).toContain("Receptor Público en General exige UsoCFDI S01");
  });

  it("rechaza Receptor XAXX010101000 con régimen distinto de 616", () => {
    expect(
      erroresGlobal({
        receptor: { ...globalInput.receptor, regimenFiscalReceptor: "601" },
      }),
    ).toContain("Receptor Público en General exige RegimenFiscalReceptor 616");
  });

  it("rechaza Receptor Público en General con Nombre distinto de PUBLICO EN GENERAL", () => {
    expect(
      erroresGlobal({
        receptor: { ...globalInput.receptor, nombre: "OTRO NOMBRE" },
      }),
    ).toContain("Receptor Público en General exige Nombre PUBLICO EN GENERAL");
  });

  it("rechaza Receptor Público en General cuyo CP difiere de LugarExpedicion", () => {
    expect(
      erroresGlobal({
        receptor: { ...globalInput.receptor, codigoPostal: "06600" },
      }),
    ).toContain(
      "Receptor Público en General: DomicilioFiscalReceptor debe igualar LugarExpedicion",
    );
  });

  it("rechaza Periodicidad fuera del catálogo c_Periodicidad", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "99", meses: "12", año: "2026" },
      }),
    ).toContain("Periodicidad inválida");
  });

  it("rechaza Meses fuera de 01–12 cuando Periodicidad ≠ Bimestre", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "04", meses: "13", año: "2026" },
      }),
    ).toContain("Meses fuera de rango para la Periodicidad");
  });

  it("rechaza Bimestre (05) con meses fuera de 13–18", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "05", meses: "03", año: "2026" },
      }),
    ).toContain("Meses fuera de rango para la Periodicidad");
  });

  it("rechaza Bimestre 13–18 cuando el EMISOR no es régimen 621", () => {
    expect(
      erroresGlobal({
        emisor: { ...globalInput.emisor, regimenFiscal: "612" },
        informacionGlobal: { periodicidad: "05", meses: "13", año: "2026" },
      }),
    ).toContain("Bimestre 13–18 exige régimen 621 del emisor");
  });

  it("acepta Bimestre 13–18 cuando el EMISOR es régimen 621", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "05", meses: "13", año: "2026" },
      }),
    ).toEqual([]);
  });

  it("rechaza Año que no es de 4 dígitos", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "04", meses: "12", año: "26" },
      }),
    ).toContain("Año inválido");
  });

  it("rechaza Año anterior a los 5 ejercicios previos a la Fecha", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "04", meses: "12", año: "2015" },
      }),
    ).toContain("Año fuera de rango respecto a la Fecha");
  });

  it("rechaza Año posterior al de la Fecha", () => {
    expect(
      erroresGlobal({
        informacionGlobal: { periodicidad: "04", meses: "12", año: "2027" },
      }),
    ).toContain("Año fuera de rango respecto a la Fecha");
  });
});
