import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { FileDownloadArtifactStore } from "../../src/sat/artifacts.js";
import { generateKey, cifradoBinarioLazy } from "../../src/sat/cifrado.js";
import { extractXmlEntries } from "../../src/fin/cfdiIndex.js";

async function makeZipBase64(entries: Record<string, string>): Promise<string> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content);
  }
  return zip.generateAsync({ type: "base64" });
}

describe("cifrado de zips (issue #230)", () => {
  it("FileDownloadArtifactStore cifra en disco y descifra al leer", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cifrado-zips-"));
    try {
      const cifrado = cifradoBinarioLazy(async () => generateKey());
      const store = new FileDownloadArtifactStore(dir, cifrado);

      const zipBase64 = await makeZipBase64({ "cfdi.xml": "<cfdi/>" });
      const file = await store.save("rfc_2026-01-01_2026-01-31", "emitidos", 0, zipBase64);

      // En disco NO está el zip en claro: el buffer cifrado difiere del zip plano.
      const raw = readFileSync(file);
      expect(raw.equals(Buffer.from(zipBase64, "base64"))).toBe(false);

      // load descifra y devuelve el zip original.
      const loaded = await store.load("rfc_2026-01-01_2026-01-31", "emitidos");
      expect(loaded).toEqual([zipBase64]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("extractXmlEntries descifra antes de unzippear", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cifrado-extract-"));
    try {
      const cifrado = cifradoBinarioLazy(async () => generateKey());
      const zipBase64 = await makeZipBase64({ "cfdi.xml": "<cfdi:Comprobante/>" });

      // Escribo el zip CIFRADO a disco (como lo haría el store).
      const zipPath = path.join(dir, "enc.zip");
      const encrypted = await cifrado.encrypt(Buffer.from(zipBase64, "base64"));
      writeFileSync(zipPath, encrypted);

      const entries = await extractXmlEntries(zipPath, cifrado);
      expect(entries).toEqual([{ name: "cfdi.xml", xml: "<cfdi:Comprobante/>" }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
