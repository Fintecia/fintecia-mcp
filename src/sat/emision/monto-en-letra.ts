/**
 * "Importe con letra" (MXN) para la representación impresa del CFDI
 * (RMF 2.7.1.7). Convierte un monto a su forma en palabras en español
 * mexicano, con centavos en el formato bancario del SAT:
 *
 *   "DOS MIL CIENTO SETENTA Y UN PESOS 20/100 M.N."
 *
 * Solo enteros no negativos y centavos, pesos MXN. No depende de ninguna
 * librería externa (TS puro, seguro para distribuir en el MCP desktop).
 */

const UNIDADES = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho",
  "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis",
  "diecisiete", "dieciocho", "diecinueve",
];

/** 21..29 (formas fusionadas, con acento). */
const VEINTIUNOS = [
  "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco",
  "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];

const DECENAS = [
  "", "", "veinte", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta",
  "ochenta", "noventa",
];

const CENTENAS = [
  "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos",
  "seiscientos", "setecientos", "ochocientos", "novecientos",
];

/** Límite soportado (hasta 999 millones). */
const LIMITE = 1_000_000_000;

/**
 * Apocopa "uno" → "un" y "veintiuno" → "veintiún" cuando el número antecede a
 * un sustantivo ("un peso", "veintiún mil", "ciento un pesos").
 */
function apocopar(s: string): string {
  if (s === "uno") return "un";
  if (s === "veintiuno") return "veintiún";
  if (s.endsWith(" uno")) return `${s.slice(0, -4)} un`;
  return s;
}

/** 0..99 en palabras. */
function dosCifras(n: number): string {
  if (n < 20) return UNIDADES[n];
  if (n < 30) return VEINTIUNOS[n - 21];
  const decena = Math.floor(n / 10);
  const unidad = n % 10;
  return unidad === 0 ? DECENAS[decena] : `${DECENAS[decena]} y ${UNIDADES[unidad]}`;
}

/** 0..999 en palabras. */
function tresCifras(n: number): string {
  const centena = Math.floor(n / 100);
  const resto = n % 100;
  if (centena === 0) return dosCifras(resto);
  if (resto === 0) return centena === 1 ? "cien" : CENTENAS[centena];
  return `${centena === 1 ? "ciento" : CENTENAS[centena]} ${dosCifras(resto)}`;
}

/**
 * Entero no negativo (< 1e9) a palabras en español (minúsculas).
 * "uno"/"veintiuno" quedan apocopados solo cuando son multiplicadores de
 * "mil"/"millón"; la forma final la apocopa `montoEnLetra`.
 */
export function numeroALetras(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= LIMITE) {
    throw new Error(`numeroALetras: entero fuera de rango (0 ≤ n < ${LIMITE}): ${n}`);
  }
  if (n === 0) return "cero";

  const millones = Math.floor(n / 1_000_000);
  const restoMillones = n % 1_000_000;
  const miles = Math.floor(restoMillones / 1000);
  const resto = restoMillones % 1000;

  const partes: string[] = [];
  if (millones > 0) {
    partes.push(
      millones === 1 ? "un millón" : `${apocopar(numeroALetras(millones))} millones`,
    );
  }
  if (miles > 0) {
    partes.push(miles === 1 ? "mil" : `${apocopar(numeroALetras(miles))} mil`);
  }
  if (resto > 0) {
    partes.push(tresCifras(resto));
  }
  return partes.join(" ");
}

/**
 * Monto MXN → "importe con letra" en mayúsculas, con centavos /100 M.N.
 * Ejemplos:
 *   montoEnLetra(2171.2)   → "DOS MIL CIENTO SETENTA Y UN PESOS 20/100 M.N."
 *   montoEnLetra(1)        → "UN PESO 00/100 M.N."
 *   montoEnLetra(0)        → "CERO PESOS 00/100 M.N."
 */
export function montoEnLetra(monto: number): string {
  if (!Number.isFinite(monto) || monto < 0) {
    throw new Error(`montoEnLetra: monto inválido: ${monto}`);
  }
  const totalCents = Math.round(monto * 100);
  const pesos = Math.floor(totalCents / 100);
  const centavos = totalCents % 100;

  const palabras = apocopar(numeroALetras(pesos)).toUpperCase();
  const sustantivo = pesos === 1 ? "PESO" : "PESOS";
  return `${palabras} ${sustantivo} ${String(centavos).padStart(2, "0")}/100 M.N.`;
}
