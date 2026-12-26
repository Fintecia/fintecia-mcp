import { readFileSync } from "node:fs";
import { describe, test, expect } from "bun:test";
import { generarCSD } from "../src/sat/csd-solicitud/generar.js";
import { leerEfirmaCer } from "../src/sat/csd-solicitud/efirma.js";
import { crearRequerimiento, verificarRequerimiento } from "../src/sat/csd-solicitud/csr.js";
import { descifrarLlavePrivada } from "../src/sat/csd-solicitud/pkcs8.js";
import type { SubjectSAT } from "../src/sat/csd-solicitud/subject.js";

const fixture = (nombre: string) =>
  new Uint8Array(readFileSync(new URL(`fixtures/csd/${nombre}`, import.meta.url)));

// e.firmas de prueba (autofirmadas con OpenSSL, datos ficticios). Contraseña 12345678a.
const FISICA = {
  sucursal: "Matriz Coyoacán",
  contrasena: "tres tristes tigres 42",
  efirmaCer: fixture("efirma.cer"),
  efirmaKey: fixture("efirma.key"),
  efirmaContrasena: "12345678a",
};

describe("leerEfirmaCer", () => {
  test("persona física: nombre, RFC y CURP salen del certificado", () => {
    expect(leerEfirmaCer(fixture("efirma.cer")).titular).toEqual({
      tipo: "fisica",
      nombre: "MARIA PRUEBA NANDU",
      rfc: "CACX7605101P8",
      curp: "XEXX010101HNEXXXA4",
    });
  });

  test("persona moral: RFC y CURP del representante después de la /", () => {
    expect(leerEfirmaCer(fixture("efirma-moral.cer")).titular).toEqual({
      tipo: "moral",
      nombre: "ESCUELA KEMPER URGATE SA DE CV",
      rfc: "EKU9003173C9",
      curp: "",
      rfcRepresentante: "CACX7605101P8",
      curpRepresentante: "XEXX010101HNEXXXA4",
    });
  });
});

describe("generarCSD", () => {
  test("genera .key, .req y .sdg válidos desde la e.firma", async () => {
    const a = await generarCSD(FISICA, new Date("2027-01-15T12:00:00-06:00"));

    expect(a.titular.rfc).toBe("CACX7605101P8");
    expect(a.nombreKey).toBe("CSD_CACX7605101P8_Matriz_Coyoacan.key");
    expect(a.nombreSdg).toBe("CSD_CACX7605101P8_Matriz_Coyoacan.sdg");

    // El .req es un PKCS#10 firmado y verificable.
    expect(await verificarRequerimiento(a.req)).toBe(true);

    // El .key abre con la contraseña del CSD (PKCS#8 cifrado).
    const pkcs8 = await descifrarLlavePrivada(a.key, FISICA.contrasena);
    expect(pkcs8.length).toBeGreaterThan(1000);

    // El .sdg es un CMS SignedData (ASN.1 ContentInfo).
    expect(a.sdg[0]).toBe(0x30);
    expect(a.sdg.length).toBeGreaterThan(2000);
  });

  test("rechaza una e.firma cuya llave no corresponde al certificado", async () => {
    await expect(
      generarCSD({ ...FISICA, efirmaKey: fixture("efirma-moral.key") }),
    ).rejects.toThrow(/no corresponde/);
  });

  test("rechaza una contraseña del CSD demasiado corta", async () => {
    await expect(generarCSD({ ...FISICA, contrasena: "corta" })).rejects.toThrow(/contraseña/i);
  });

  test("rechaza una contraseña del CSD con ñ o acentos (no-ASCII)", async () => {
    await expect(generarCSD({ ...FISICA, contrasena: "clave con ñ 42" })).rejects.toThrow(/ñ ni acentos/i);
  });
});

describe("crearRequerimiento (limitaciones del trámite)", () => {
  const subjectBase: SubjectSAT = {
    uniqueIdentifier: "CACX7605101P8",
    serialNumber: "XEXX010101HNEXXXA4",
    atributoNombre: "CN",
    nombre: "MARIA PRUEBA NANDU",
    sucursal: "Matriz",
  };

  test("rechaza un RFC con Ñ", async () => {
    await expect(
      crearRequerimiento(
        { ...subjectBase, uniqueIdentifier: "ÑACX7605101P8" },
        {} as unknown as CryptoKeyPair,
      ),
    ).rejects.toThrow(/no lo soporta/);
  });

  test("rechaza un RFC con &", async () => {
    await expect(
      crearRequerimiento(
        { ...subjectBase, uniqueIdentifier: "&ACX7605101P8" },
        {} as unknown as CryptoKeyPair,
      ),
    ).rejects.toThrow(/no lo soporta/);
  });
});
