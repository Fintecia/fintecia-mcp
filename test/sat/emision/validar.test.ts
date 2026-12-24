import { readFileSync } from "node:fs";
import path from "node:path";
import { Credential } from "@nodecfdi/credentials/node";
import { sealCfdi } from "../../../src/sat/emision/seal.js";
import { validarPreTimbre } from "../../../src/sat/emision/validar.js";

const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);
const credential = Credential.create(CER, KEY, "test-password");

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

describe("validarPreTimbre (T8)", () => {
  it("un CFDI sellado correctamente pasa sin errores", () => {
    const sealed = sealCfdi(XML, credential);
    expect(validarPreTimbre(sealed, credential)).toEqual([]);
  });

  it("rechaza una entrada sin Comprobante", () => {
    expect(validarPreTimbre("esto no es xml", credential)).toContain(
      "falta el elemento Comprobante",
    );
  });

  it("detecta un campo obligatorio faltante", () => {
    // Sella el XML SIN Moneda (el sello cubre esa cadena), para aislar el check
    // de campo del check de sello.
    const sinMoneda = XML.replace(' Moneda="MXN"', "");
    const sealed = sealCfdi(sinMoneda, credential);
    expect(validarPreTimbre(sealed, credential)).toContain(
      "falta Comprobante.Moneda",
    );
  });

  it("detecta un sello incorrecto (XML manipulado tras sellar)", () => {
    const sealed = sealCfdi(XML, credential);
    const tampered = sealed.replace('Total="2320.00"', 'Total="9999.00"');
    expect(validarPreTimbre(tampered, credential)).toContain(
      "sello no verifica contra la cadena original",
    );
  });

  it("detecta la falta de Sello", () => {
    expect(validarPreTimbre(XML, credential)).toContain("falta Sello");
  });

  it("un CFDI con acentos sella y valida (cadena original en UTF-8)", () => {
    const conAcentos = XML.replace(
      'Descripcion="Servicio"',
      'Descripcion="tecnologías de la información"',
    );
    const sealed = sealCfdi(conAcentos, credential);
    expect(validarPreTimbre(sealed, credential)).toEqual([]);
  });
});
