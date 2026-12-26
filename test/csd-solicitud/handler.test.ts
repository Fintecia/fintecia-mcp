import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandlers } from "../../src/handlers.js";
import { InMemoryFielProvider } from "../../src/sat/fielProvider.js";
import { FileFielStore } from "../../src/fiel/store.js";
import { derToPem } from "../../src/sat/csd-solicitud/pem.js";

// handlers.ts importa `./fiel/fiel.js` (extractRazonSocial) que arrastra nodecfdi
// (ESM-only). Lo stubeamos igual que cfdi-emitir-handler.test.ts.
jest.mock("../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

const fixture = (nombre: string) =>
  new Uint8Array(readFileSync(new URL(`../fixtures/csd/${nombre}`, import.meta.url)));

const RFC = "CACX7605101P8";
const cerPem = derToPem(fixture("efirma.cer"), "CERTIFICATE");
const keyPem = derToPem(fixture("efirma.key"), "ENCRYPTED PRIVATE KEY");

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("csd_generar_solicitud handler (T4)", () => {
  let dir: string;
  let storeDir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "csd-solicitud-handler-"));
    storeDir = mkdtempSync(path.join(tmpdir(), "csd-solicitud-store-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(storeDir, { recursive: true, force: true });
  });

  it("genera el .sdg, guarda la .key pendiente y devuelve la ruta", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: cerPem, key: keyPem, password: "12345678a" }, "fiel");
    const fielStore = new FileFielStore(storeDir);

    const handlers = createHandlers({ fielProvider, fielStore, cfdiLocalDir: dir });

    const output = text(
      await handlers.get("csd_generar_solicitud")!({
        rfc: RFC,
        sucursal: "Matriz Coyoacán",
        contrasena: "tres tristes tigres 42",
      }),
    );

    // La .key quedó guardada como CSD pendiente (sin .cer todavía).
    expect(await fielStore.hasPendingCsd(RFC)).toBe(true);

    // El .sdg se escribió en el dir inyectado (cfdiLocalDir).
    const sdgPath = path.join(dir, "CSD_CACX7605101P8_Matriz_Coyoacan.sdg");
    expect(output).toContain(sdgPath);
    const sdg = await readFile(sdgPath);
    expect(sdg[0]).toBe(0x30); // CMS SignedData (ASN.1 ContentInfo)
  });

  it("reporta claro si no hay e-firma local", async () => {
    const handlers = createHandlers({
      fielProvider: new InMemoryFielProvider(), // vacío
      fielStore: new FileFielStore(storeDir),
      cfdiLocalDir: dir,
    });

    const output = text(
      await handlers.get("csd_generar_solicitud")!({
        rfc: "AAA010101AAA",
        sucursal: "X",
        contrasena: "abcdefgh",
      }),
    );
    expect(output).toContain("No hay e-firma local");
  });

  it("pide los tres campos si falta alguno", async () => {
    const handlers = createHandlers({
      fielProvider: new InMemoryFielProvider(),
      fielStore: new FileFielStore(storeDir),
      cfdiLocalDir: dir,
    });
    const output = text(await handlers.get("csd_generar_solicitud")!({}));
    expect(output).toContain("se requieren rfc, sucursal y contrasena");
  });
});
