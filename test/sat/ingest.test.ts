import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import {
  extractoFromXml,
  unzipBase64Zip,
} from "../../src/sat/ingest.js";

describe("unzipBase64Zip", () => {
  it("descomprime las entries .xml en orden de nombre e ignora otras", async () => {
    const zip = new JSZip();
    zip.file("b.xml", "<b/>");
    zip.file("a.xml", "<a/>");
    zip.file("nota.txt", "no es xml");
    const zipBase64 = await zip.generateAsync({ type: "base64" });

    const entries = await unzipBase64Zip(zipBase64);
    expect(entries.map((e) => e.name)).toEqual(["a.xml", "b.xml"]);
    expect(entries.map((e) => e.xml)).toEqual(["<a/>", "<b/>"]);
  });
});

describe("extractoFromXml", () => {
  const xml = readFileSync(
    path.resolve(process.cwd(), "test/fixtures/cfdi-ingreso-40.xml"),
    "utf8",
  );

  it("parsea y deriva el extracto contable (S3) sin campos de firma", () => {
    const extracto = extractoFromXml(xml);
    expect(extracto.emisorRfc).toBe("XAXX010101000");
    expect(extracto.uuid).toBe("6128396f-c09b-4ec6-8697-43d6e6ec1e51");
    expect(extracto.total).toBe(2171.2);
    // Los campos de firma no forman parte del extracto.
    expect("selloSAT" in extracto).toBe(false);
    expect("selloCFD" in extracto).toBe(false);
  });
});
