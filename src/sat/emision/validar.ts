/**
 * Validación del CFDI emitido ANTES de enviarlo al PAC (FEP #220, T8 / S8).
 *
 * Evita gastar un folio en un XML inválido. Comprueba:
 *   1. XML bien formado (parseable).
 *   2. Campos obligatorios clave (ClaveProdServ, UsoCFDI, régimen, moneda…).
 *   3. Cadena original + sello correctos: recomputa la cadena (TS puro) y
 *      verifica el Sello con el CSD.
 *
 * Devuelve la lista de errores (vacía = listo para timbrar). Es un sanity-check
 * local: el PAC y el SAT también validan (y rechazan) al timbrar.
 */

import { XMLParser } from "fast-xml-parser";
import { Credential } from "@nodecfdi/credentials/node";
import { buildCadenaOriginal } from "./cadena-origen.js";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseAttributeValue: false,
  trimValues: false,
});

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Revisa pares [valor, nombre] y acumula los que falten. */
function checkRequired(
  errores: string[],
  fields: Array<[string | undefined, string]>,
): void {
  for (const [value, name] of fields) {
    if (value == null || value === "") {
      errores.push(`falta ${name}`);
    }
  }
}

export function validarPreTimbre(
  xmlSellado: string,
  credential: Credential,
): string[] {
  const errores: string[] = [];

  // 1. XML bien formado.
  let c: Record<string, unknown>;
  try {
    const parsed = parser.parse(xmlSellado);
    c = (parsed["cfdi:Comprobante"] || parsed["Comprobante"]) as Record<
      string,
      unknown
    >;
  } catch {
    return ["XML no parseable"];
  }
  if (!c) {
    return ["falta el elemento Comprobante"];
  }

  // 2. Campos obligatorios clave.
  const emisor = (c["cfdi:Emisor"] || c["Emisor"]) as Record<string, unknown>;
  const receptor = (c["cfdi:Receptor"] || c["Receptor"]) as Record<string, unknown>;
  const conceptosNode = (c["cfdi:Conceptos"] || c["Conceptos"]) as
    | Record<string, unknown>
    | undefined;
  const conceptos = toArray(
    (conceptosNode?.["cfdi:Concepto"] || conceptosNode?.["Concepto"]) as
      | Record<string, unknown>
      | Array<Record<string, unknown>>
      | undefined,
  );

  checkRequired(errores, [
    [c["@_Version"] as string | undefined, "Comprobante.Version"],
    [c["@_Fecha"] as string | undefined, "Comprobante.Fecha"],
    [c["@_SubTotal"] as string | undefined, "Comprobante.SubTotal"],
    [c["@_Moneda"] as string | undefined, "Comprobante.Moneda"],
    [c["@_Total"] as string | undefined, "Comprobante.Total"],
    [c["@_TipoDeComprobante"] as string | undefined, "Comprobante.TipoDeComprobante"],
    [c["@_LugarExpedicion"] as string | undefined, "Comprobante.LugarExpedicion"],
    [emisor?.["@_Rfc"] as string | undefined, "Emisor.Rfc"],
    [emisor?.["@_RegimenFiscal"] as string | undefined, "Emisor.RegimenFiscal"],
    [receptor?.["@_Rfc"] as string | undefined, "Receptor.Rfc"],
    [receptor?.["@_UsoCFDI"] as string | undefined, "Receptor.UsoCFDI"],
    [receptor?.["@_RegimenFiscalReceptor"] as string | undefined, "Receptor.RegimenFiscalReceptor"],
  ]);
  for (const co of conceptos) {
    checkRequired(errores, [
      [co["@_ClaveProdServ"] as string | undefined, "Concepto.ClaveProdServ"],
      [co["@_ClaveUnidad"] as string | undefined, "Concepto.ClaveUnidad"],
      [co["@_Descripcion"] as string | undefined, "Concepto.Descripcion"],
    ]);
  }

  // 3. Cadena original + sello.
  const sello = c["@_Sello"] as string | undefined;
  if (!sello) {
    errores.push("falta Sello");
  } else {
    try {
      const cadena = buildCadenaOriginal(xmlSellado);
      // Igual que el sellado: la cadena se firma/verifica sobre sus bytes UTF-8.
      const utf8Binary = Buffer.from(cadena, "utf8").toString("latin1");
      const signature = Buffer.from(sello, "base64").toString("binary");
      if (!credential.verify(utf8Binary, signature, "sha256")) {
        errores.push("sello no verifica contra la cadena original");
      }
    } catch (e) {
      errores.push(`cadena original: ${(e as Error).message}`);
    }
  }

  return errores;
}
