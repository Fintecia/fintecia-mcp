import { readFileSync } from "node:fs";
import path from "node:path";
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { Credential } from "@nodecfdi/credentials/node";
import {
  signCadenaOriginal,
  replaceSello,
  sealCfdi,
} from "../../../src/sat/emision/seal.js";
import { buildCadenaOriginal } from "../../../src/sat/emision/cadena-origen.js";

// Fixture FIEL de test (PKCS#8 PEM cifrado, password `test-password`) — sirve para ejercitar el
// crypto core de firma; no es un CSD real.
const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);
const credential = Credential.create(CER, KEY, "test-password");

// CFDI 4.0 mínimo con Sello="" (el placeholder que T4 emite y T5 reemplaza).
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

  it("es determinista: misma cadena y key → mismo sello", () => {
    const a = signCadenaOriginal("cadena A", credential);
    const b = signCadenaOriginal("cadena A", credential);
    expect(a).toBe(b);
  });

  it("firma la cadena en UTF-8 (los acentos no rompen el sello)", () => {
    const cadena = "PÚBLICO EN GENERAL | tecnologías de la información";
    const sello = signCadenaOriginal(cadena, credential);

    const pubKey = createPublicKey(credential.certificate().pem());
    const sig = Buffer.from(sello, "base64");
    // El SAT verifica sobre los bytes UTF-8 de la cadena original.
    expect(cryptoVerify("sha256", Buffer.from(cadena, "utf8"), pubKey, sig)).toBe(true);
  });

  it("produce sellos distintos para cadenas distintas", () => {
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

  it("lanza si hay múltiples placeholders (no reemplaza el primero en silencio)", () => {
    const xml = '<a Sello=""/><cfdi:Comprobante Sello=""/>';
    expect(() => replaceSello(xml, "x")).toThrow(/múltiples/);
  });
});

describe("sealCfdi (flujo compuesto end-to-end)", () => {
  it("sella el XML y el Sello verifica contra la cadena original", () => {
    const sealed = sealCfdi(XML, credential);

    expect(sealed).not.toContain('Sello=""');

    const m = sealed.match(/Sello="([^"]+)"/);
    expect(m).not.toBeNull();
    const sello = m![1];

    // La cadena original excluye Sello/Certificado, así que es la misma para el
    // XML pre-sello y el sellado.
    const cadena = buildCadenaOriginal(XML);
    const signature = Buffer.from(sello, "base64").toString("binary");
    expect(credential.verify(cadena, signature, "sha256")).toBe(true);
  });
});
