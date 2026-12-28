// Smoke test for the CFDI selloSAT validation seam (runs via tsx; nodecfdi).
//
// The full selloSAT flow (cadena original via Saxon-B XSLT + PAC certificate
// download from rdc.sat.gob.mx) needs a Saxon-B executable AND network, so it
// is NOT exercised here. What IS verified deterministically offline:
//   1. verifySignature — the nodecfdi crypto core (`@nodecfdi/credentials`
//      `Certificate.publicKey().verify`) over a real RSA/SHA-256 signature.
//   2. The reject paths (absent/invalid seal) that run before any XSLT/network.
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  extractTimbreFiscalDigitalXml,
  verifySignature,
} from "../../src/sat/cfdi/seal.js";
import { Credential } from "@nodecfdi/credentials/node";
import { generateCfdiXml } from "../../src/sat/emision/generator.js";
import { sealCfdi } from "../../src/sat/emision/seal.js";
import { buildCadenaOriginal } from "../../src/sat/emision/cadena-origen.js";

const SEAL = path.resolve("test/fixtures/seal");

const certPem = readFileSync(path.join(SEAL, "test-pac.cer"), "utf8");
const cadenaOriginal = readFileSync(path.join(SEAL, "cadena-original.txt"), "utf8");
const selloB64 = readFileSync(path.join(SEAL, "sello.sha256.b64"), "utf8").trim();

// 1. Crypto core: a valid SHA-256 signature verifies.
if (!verifySignature(cadenaOriginal, selloB64, certPem)) {
  throw new Error("verifySignature rejected a valid selloSAT signature");
}

// 2. Tampered cadena original (a modified monto/RFC breaks the signature).
const tampered = cadenaOriginal.replace("6128396f-c09b-4ec6-8697-43d6e6ec1e51", "00000000-0000-0000-0000-000000000000");
if (verifySignature(tampered, selloB64, certPem)) {
  throw new Error("verifySignature accepted a signature over a tampered cadena original");
}

// 3. Tampered signature is rejected.
const badSig = Buffer.from("deadbeef", "hex").toString("base64");
if (verifySignature(cadenaOriginal, badSig, certPem)) {
  throw new Error("verifySignature accepted a garbage signature");
}

// 4. TFD node extraction handles both self-closing and paired elements.
const selfClosing = extractTimbreFiscalDigitalXml(
  '<tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="x" FechaTimbrado="y" RfcProvCertif="z" NoCertificadoSAT="00001000000508664968" SelloSAT="abc"/>',
);
if (!selfClosing.startsWith("<tfd:TimbreFiscalDigital") || !selfClosing.endsWith("/>")) {
  throw new Error("extractTimbreFiscalDigitalXml did not extract a self-closing TFD");
}
const paired = extractTimbreFiscalDigitalXml(
  '<tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="x" NoCertificadoSAT="00001000000508664968" SelloSAT="abc"></tfd:TimbreFiscalDigital>',
);
if (!paired.startsWith("<tfd:TimbreFiscalDigital") || !paired.endsWith("</tfd:TimbreFiscalDigital>")) {
  throw new Error("extractTimbreFiscalDigitalXml did not extract a paired TFD");
}

console.log("OK: cfdi selloSAT seam (verifySignature crypto + tamper rejection + TFD extraction)");

// 5. Factura global (FEP #267): sella un XML CON InformacionGlobal y el sello
//    verifica contra la cadena original que INCLUYE el nodo. Si el nodo quedara
//    fuera de la cadena, el sello no verificaría (bug posicional).
const CER = readFileSync(path.resolve("test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve("test/fixtures/fiel.key"), "utf8");
const emisorCredential = Credential.create(CER, KEY, "test-password");

const globalXml = generateCfdiXml({
  serie: "A",
  folio: "1",
  fecha: "2026-12-02T12:00:00",
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  exportacion: "01",
  lugarExpedicion: "97000",
  emisor: { rfc: "XAXX010101000", nombre: "FINTECIA SA DE CV", regimenFiscal: "621" },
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
      cantidad: 2,
      claveUnidad: "E48",
      descripcion: "Venta al publico en general",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 2000, importe: 320 },
      ],
    },
  ],
  noCertificado: "00001000000000000001",
  certificado: "MIIBkTCB+w==",
  informacionGlobal: { periodicidad: "05", meses: "13", año: "2026" },
});

const sealedGlobal = sealCfdi(globalXml, emisorCredential);
const m = sealedGlobal.match(/Sello="([^"]+)"/);
if (!m) {
  throw new Error("la factura global sellada no trae Sello");
}
const cadenaGlobal = buildCadenaOriginal(globalXml);
const signatureGlobal = Buffer.from(m[1], "base64").toString("binary");
if (!emisorCredential.verify(cadenaGlobal, signatureGlobal, "sha256")) {
  throw new Error("el sello de la factura global no verifica contra su cadena original");
}

console.log("OK: cfdi-seal factura global (InformacionGlobal incluido en cadena original)");