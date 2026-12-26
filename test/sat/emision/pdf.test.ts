import { readFileSync } from "node:fs";
import path from "node:path";
import { parseCfdiXml } from "../../../src/sat/cfdi/parser.js";
import {
  qrContent,
  buildFacturaPdf,
  extractNoCertificado,
  formatFecha,
  withLabel,
  REGIMEN_FISCAL,
  USO_CFDI,
  FORMA_PAGO,
  METODO_PAGO,
  MONEDA,
} from "../../../src/sat/emision/pdf.js";
import { montoEnLetra } from "../../../src/sat/emision/monto-en-letra.js";

const xml = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);
const cfdi = parseCfdiXml(xml);

describe("qrContent (T11)", () => {
  it("arma la URL de verificación SAT con los 4 campos", () => {
    const url = qrContent(cfdi);
    expect(url).toContain(
      "https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx",
    );
    expect(url).toContain("re=XAXX010101000");
    expect(url).toContain(`id=${cfdi.uuid}`);
    expect(url).toContain("tt=2171.2");
  });
});

describe("buildFacturaPdf (T11)", () => {
  it("genera un PDF válido (empieza con %PDF) desde el XML timbrado", async () => {
    const pdf = await buildFacturaPdf(xml);
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(1000);
    expect(pdf.subarray(0, 4).toString("ascii")).toBe("%PDF");
    // Trailer del PDF presente (marca de cierre).
    expect(pdf.toString("latin1")).toContain("%%EOF");
  });

  it("acepta branding (color de marca + logo PNG) y sigue generando un PDF válido", async () => {
    const png1x1 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const pdf = await buildFacturaPdf(xml, {
      brandColor: "#FF0000",
      logoBase64: png1x1,
      logoMime: "image/png",
    });
    expect(pdf.subarray(0, 4).toString("ascii")).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe("extractNoCertificado (T11)", () => {
  it("extrae el nº de serie del CSD del emisor del Comprobante", () => {
    const xmlConNoCert = xml.replace(
      "<cfdi:Comprobante ",
      '<cfdi:Comprobante NoCertificado="00001000000508664968" ',
    );
    expect(extractNoCertificado(xmlConNoCert)).toBe("00001000000508664968");
  });

  it("devuelve null cuando el Comprobante no trae NoCertificado", () => {
    expect(extractNoCertificado(xml)).toBeNull();
  });
});

describe("formatFecha (T11)", () => {
  it("formatea ISO a DD/MM/YYYY HH:MM:SS", () => {
    expect(formatFecha("2024-01-15T10:30:00")).toBe("15/01/2024 10:30:00");
  });

  it("devuelve el texto crudo si no es una fecha ISO", () => {
    expect(formatFecha("no-es-fecha")).toBe("no-es-fecha");
  });
});

describe("withLabel (T11)", () => {
  it("agrega la etiqueta legible al código", () => {
    expect(withLabel("601", REGIMEN_FISCAL)).toBe(
      "601 · General de Ley Personas Morales",
    );
    expect(withLabel("G03", USO_CFDI)).toBe("G03 · Gastos en general");
    expect(withLabel("PUE", METODO_PAGO)).toBe("PUE · Pago en una sola exhibición");
    expect(withLabel("03", FORMA_PAGO)).toBe(
      "03 · Transferencia electrónica de fondos",
    );
    expect(withLabel("MXN", MONEDA)).toBe("MXN · Peso Mexicano");
  });

  it("cae al código crudo si no está en el catálogo", () => {
    expect(withLabel("ZZZ", REGIMEN_FISCAL)).toBe("ZZZ");
  });

  it("devuelve raya para null/undefined", () => {
    expect(withLabel(null, REGIMEN_FISCAL)).toBe("—");
  });
});

describe("montoEnLetra (T11)", () => {
  it("convierte enteros + centavos a importe con letra", () => {
    expect(montoEnLetra(2171.2)).toBe(
      "DOS MIL CIENTO SETENTA Y UN PESOS 20/100 M.N.",
    );
    expect(montoEnLetra(1234.56)).toBe(
      "MIL DOSCIENTOS TREINTA Y CUATRO PESOS 56/100 M.N.",
    );
  });

  it("maneja cero, uno y plural", () => {
    expect(montoEnLetra(0)).toBe("CERO PESOS 00/100 M.N.");
    expect(montoEnLetra(1)).toBe("UN PESO 00/100 M.N.");
    expect(montoEnLetra(1.5)).toBe("UN PESO 50/100 M.N.");
  });

  it("maneja cientos y miles irregulares", () => {
    expect(montoEnLetra(100)).toBe("CIEN PESOS 00/100 M.N.");
    expect(montoEnLetra(101)).toBe("CIENTO UN PESOS 00/100 M.N.");
    expect(montoEnLetra(1000)).toBe("MIL PESOS 00/100 M.N.");
    expect(montoEnLetra(1001.05)).toBe("MIL UN PESOS 05/100 M.N.");
    expect(montoEnLetra(1100)).toBe("MIL CIEN PESOS 00/100 M.N.");
  });

  it("apocopa veintiuno y maneja millones", () => {
    expect(montoEnLetra(21000)).toBe("VEINTIÚN MIL PESOS 00/100 M.N.");
    expect(montoEnLetra(1000000)).toBe("UN MILLÓN PESOS 00/100 M.N.");
    expect(montoEnLetra(2000000)).toBe("DOS MILLONES PESOS 00/100 M.N.");
  });
});
