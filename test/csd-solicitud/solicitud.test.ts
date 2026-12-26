import { readFileSync } from "node:fs";
import { describe, test, expect, jest } from "bun:test";
import { solicitudCsd, SinEfirmaError } from "../../src/sat/csd-solicitud/solicitud.js";
import { pemToDer, derToPem } from "../../src/sat/csd-solicitud/pem.js";

const fixture = (nombre: string) =>
  new Uint8Array(readFileSync(new URL(`../fixtures/csd/${nombre}`, import.meta.url)));

describe("pemToDer / derToPem", () => {
  test("round-trip PEM ↔ DER conserva los bytes", () => {
    const der = fixture("efirma.cer");
    const pem = derToPem(der, "CERTIFICATE");
    expect(pem.startsWith("-----BEGIN CERTIFICATE-----")).toBe(true);
    expect(pem.endsWith("-----END CERTIFICATE-----\n")).toBe(true);
    expect(pemToDer(pem)).toEqual(der);
  });

  test("pemToDer también acepta base64 sin cabecera", () => {
    const der = fixture("efirma.cer");
    const b64 = Buffer.from(der).toString("base64");
    expect(pemToDer(b64)).toEqual(der);
  });
});

describe("solicitudCsd", () => {
  // El store guarda PEM; acá simulamos ese material desde los fixtures DER.
  const cerPem = derToPem(fixture("efirma.cer"), "CERTIFICATE");
  const keyPem = derToPem(fixture("efirma.key"), "ENCRYPTED PRIVATE KEY");

  test("carga la e-firma PEM, la convierte a DER y genera el CSD", async () => {
    const loadFiel = jest.fn(async () => ({
      cer: cerPem,
      key: keyPem,
      password: "12345678a",
    }));

    const a = await solicitudCsd(
      { rfc: "cacx7605101p8", sucursal: "Matriz Coyoacán", contrasena: "tres tristes tigres 42" },
      { loadFiel },
    );

    expect(loadFiel).toHaveBeenCalledWith("CACX7605101P8", "fiel");
    expect(a.titular.rfc).toBe("CACX7605101P8");
    expect(a.nombreKey).toBe("CSD_CACX7605101P8_Matriz_Coyoacan.key");
    expect(a.nombreSdg).toBe("CSD_CACX7605101P8_Matriz_Coyoacan.sdg");
    expect(a.sdg[0]).toBe(0x30); // CMS SignedData (ASN.1 ContentInfo)
  });

  test("lanza SinEfirmaError si no hay e-firma local para el RFC", async () => {
    await expect(
      solicitudCsd(
        { rfc: "AAA010101AAA", sucursal: "X", contrasena: "abcdefgh" },
        { loadFiel: async () => null },
      ),
    ).rejects.toThrow(SinEfirmaError);
  });
});
