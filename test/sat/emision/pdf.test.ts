import { readFileSync } from "node:fs";
import path from "node:path";
import { parseCfdiXml } from "../../../src/sat/cfdi/parser.js";
import { qrContent, buildFacturaPdf } from "../../../src/sat/emision/pdf.js";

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
