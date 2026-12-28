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

/** `c_Periodicidad` válido para facturas globales (RMF 2.7.1.21). */
const PERIODICIDADES = new Set(["01", "02", "03", "04", "05"]);

function parseAño(value: string | undefined): number | null {
  if (value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

/**
 * Valida las reglas bidireccionales de factura global (FEP #267, S3), scoped a
 * `TipoDeComprobante="I"` (Ingreso, lo que dispara el CFDI40130). Las dos
 * direcciones:
 *   - `InformacionGlobal ⇒ Receptor XAXX010101000` válido.
 *   - `Receptor XAXX010101000 ⇒ InformacionGlobal REQUERIDO y válido`.
 */
function validarInformacionGlobal(
  errores: string[],
  c: Record<string, unknown>,
  emisor: Record<string, unknown>,
  receptor: Record<string, unknown>,
): void {
  const tipo = c["@_TipoDeComprobante"] as string | undefined;
  if (tipo !== "I") return;

  const ig = (c["cfdi:InformacionGlobal"] || c["InformacionGlobal"]) as
    | Record<string, unknown>
    | undefined;
  const receptorRfc = receptor["@_Rfc"] as string | undefined;
  const esPublico = receptorRfc === "XAXX010101000";

  // Dirección inversa: Público en General ⇒ InformacionGlobal REQUERIDO (CFDI40130).
  if (esPublico && !ig) {
    errores.push("falta InformacionGlobal (CFDI40130)");
    return;
  }
  if (!ig) return; // factura nominativa: sin reglas de global.

  // InformacionGlobal ⇒ Receptor XAXX010101000.
  if (!esPublico) {
    errores.push("InformacionGlobal exige Receptor XAXX010101000");
    return;
  }

  // Receptor Público en General: UsoCFDI S01, régimen 616, Nombre y CP.
  if (receptor["@_UsoCFDI"] !== "S01") {
    errores.push("Receptor Público en General exige UsoCFDI S01");
  }
  if (receptor["@_RegimenFiscalReceptor"] !== "616") {
    errores.push("Receptor Público en General exige RegimenFiscalReceptor 616");
  }
  if ((receptor["@_Nombre"] as string | undefined) !== "PUBLICO EN GENERAL") {
    errores.push("Receptor Público en General exige Nombre PUBLICO EN GENERAL");
  }
  if (
    receptor["@_DomicilioFiscalReceptor"] !== (c["@_LugarExpedicion"] as string | undefined)
  ) {
    errores.push(
      "Receptor Público en General: DomicilioFiscalReceptor debe igualar LugarExpedicion",
    );
  }

  // Sin retenciones (RMF 2.7.1.21): la global no aplica si hay impuestos retenidos.
  const impuestos = (c["cfdi:Impuestos"] || c["Impuestos"]) as
    | Record<string, unknown>
    | undefined;
  const retTotales = impuestos?.["cfdi:Retenciones"] ?? impuestos?.["Retenciones"];
  const retencionesTotal = toArray(
    (retTotales as Record<string, unknown>)?.["cfdi:Retencion"] ??
      (retTotales as Record<string, unknown>)?.["Retencion"],
  );
  const hayRetencionTotal = retencionesTotal.length > 0;
  const conceptosNode = (c["cfdi:Conceptos"] || c["Conceptos"]) as
    | Record<string, unknown>
    | undefined;
  const hayRetencionConcepto = toArray(
    conceptosNode?.["cfdi:Concepto"] ?? conceptosNode?.["Concepto"],
  ).some((co) => {
    const coImp = (co as Record<string, unknown>)["cfdi:Impuestos"] ??
      (co as Record<string, unknown>)["Impuestos"];
    const coRet = (coImp as Record<string, unknown> | undefined)?.["cfdi:Retenciones"] ??
      (coImp as Record<string, unknown> | undefined)?.["Retenciones"];
    const coRetenciones = toArray(
      (coRet as Record<string, unknown>)?.["cfdi:Retencion"] ??
        (coRet as Record<string, unknown>)?.["Retencion"],
    );
    return coRetenciones.length > 0;
  });
  if (hayRetencionTotal || hayRetencionConcepto) {
    errores.push("factura global no admite impuestos retenidos (RMF 2.7.1.21)");
  }

  // Catálogos y reglas de los 3 atributos.
  const periodicidad = ig["@_Periodicidad"] as string | undefined;
  const meses = ig["@_Meses"] as string | undefined;
  const año = ig["@_Año"] as string | undefined;

  if (!PERIODICIDADES.has(periodicidad ?? "")) {
    errores.push("Periodicidad inválida");
  }

  // Meses: valor único 01–12 para periodicidad ≠ 05, 13–18 para Bimestre (05).
  const mesesNum = Number(meses);
  const bimestre = periodicidad === "05";
  if (bimestre) {
    if (!Number.isInteger(mesesNum) || mesesNum < 13 || mesesNum > 18) {
      errores.push("Meses fuera de rango para la Periodicidad");
    }
    // Bimestres 13–18 restringidos al régimen 621 del EMISOR (Incorporación Fiscal).
    if (emisor["@_RegimenFiscal"] !== "621") {
      errores.push("Bimestre 13–18 exige régimen 621 del emisor");
    }
  } else if (!Number.isInteger(mesesNum) || mesesNum < 1 || mesesNum > 12) {
    errores.push("Meses fuera de rango para la Periodicidad");
  }

  // Año: 4 dígitos, año en curso o hasta 5 ejercicios anteriores a la Fecha.
  const añoNum = parseAño(año);
  const fechaAño = Number((c["@_Fecha"] as string | undefined)?.slice(0, 4));
  if (añoNum === null || !Number.isInteger(añoNum) || String(año).length !== 4) {
    errores.push("Año inválido");
  } else if (
    !Number.isInteger(fechaAño) ||
    añoNum > fechaAño ||
    añoNum < fechaAño - 5
  ) {
    errores.push("Año fuera de rango respecto a la Fecha");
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

  // 2b. Reglas bidireccionales de factura global (FEP #267, S3).
  validarInformacionGlobal(errores, c, emisor, receptor);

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
