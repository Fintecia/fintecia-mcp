import { readFileSync } from "node:fs";
import path from "node:path";
import { Credential } from "@nodecfdi/credentials/node";
import {
  signCadenaOriginal,
  replaceSello,
} from "../../../src/sat/emision/seal.js";

// Fixture FIEL de test (PKCS#8 PEM sin password) — sirve para ejercitar el
// crypto core de firma; no es un CSD real.
const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);
const credential = Credential.create(CER, KEY, "");

describe("signCadenaOriginal (T5)", () => {
  it("firma y verifica una cadena original (round-trip RSA-SHA256)", () => {
    const cadena =
      "||4.0|XAXX010101000|2026-12-02T12:00:00||2000.00|MXN|2320.00|I|01|PUE|97000||";
    const sello = signCadenaOriginal(cadena, credential);

    expect(sello).toBeTruthy();
    expect(sello).toMatch(/^[A-Za-z0-9+/=]+$/); // base64

    const signature = Buffer.from(sello, "base64").toString("binary");
    expect(credential.verify(cadena, signature, "sha256")).toBe(true);
  });

  it("una cadena distinta no verifica el sello", () => {
    const sello = signCadenaOriginal("cadena A", credential);
    const signature = Buffer.from(sello, "base64").toString("binary");
    expect(credential.verify("cadena B", signature, "sha256")).toBe(false);
  });

  it("produce sellos distintos para cadenas distintas (no determinista fijo)", () => {
    const a = signCadenaOriginal("cadena A", credential);
    const b = signCadenaOriginal("cadena B", credential);
    expect(a).not.toBe(b);
  });
});

describe("replaceSello (T5)", () => {
  it("reemplaza el placeholder Sello=\"\" por el sello firmado", () => {
    const xml = '<cfdi:Comprobante Sello="" Version="4.0" Total="2320.00"></cfdi:Comprobante>';
    const out = replaceSello(xml, "abcDEF123=");

    expect(out).toContain('Sello="abcDEF123="');
    expect(out).not.toContain('Sello=""');
    expect(out).toContain('Version="4.0"'); // no toca el resto
  });

  it("lanza si el XML no tiene el placeholder", () => {
    expect(() =>
      replaceSello('<cfdi:Comprobante Sello="ya-firmado"/>', "x"),
    ).toThrow(/placeholder/);
  });
});
