/**
 * Vínculo asistido gasto ↔ CFDI recibido (issue #262).
 *
 * El usuario registra un gasto en "Pedir factura" (pendiente_factura). Cuando
 * la factura llega por descarga, en lugar de un matching automático frágil, el
 * usuario elige la factura de una lista de candidatas sugeridas (o la busca).
 *
 * Este módulo es puro: puntúa un CFDI recibido contra un gasto y filtra la
 * búsqueda. No hace I/O.
 */

import type { CfdiEntry } from './cfdi';

/** Subconjunto de un gasto relevante para el vínculo (monto + proveedor). */
export interface GastoParaVincular {
  monto: number;
  proveedorNombre?: string;
  proveedorRfc?: string;
}

/** Recibidas = todo lo que no es emitido (espejo de `matchesFacturaDirection`). */
export function esRecibida(c: CfdiEntry): boolean {
  return c.tipo !== 'emitidos';
}

const EPSILON_MONTO = 0.005;

function normalize(s: string): string {
  return s.trim().toLowerCase();
}

/**
 * Puntúa un CFDI recibido contra un gasto pendiente (0 = sin relación).
 *
 * Pesos: RFC exacto (5) > monto exacto (3) > nombre del emisor (1). Se suman:
 * una factura con RFC + monto exacto encabeza la lista. El monto compara con
 * una tolerancia mínima (`EPSILON_MONTO`) por el redondeo de centavos.
 */
export function puntuarCandidato(gasto: GastoParaVincular, c: CfdiEntry): number {
  if (!esRecibida(c)) return 0;

  let score = 0;

  const rfcGasto = normalize(gasto.proveedorRfc ?? '');
  const rfcEmisor = normalize(c.emisorRfc ?? '');
  if (rfcGasto !== '' && rfcGasto === rfcEmisor) score += 5;

  if (Math.abs(c.total - gasto.monto) < EPSILON_MONTO) score += 3;

  const nombre = normalize(gasto.proveedorNombre ?? '');
  const emisor = normalize(c.emisorNombre ?? '');
  if (nombre !== '' && emisor !== '' && (emisor.includes(nombre) || nombre.includes(emisor))) {
    score += 1;
  }

  return score;
}

/**
 * CFDI recibidos ordenados por relevancia para el gasto (mejor puntaje
 * primero, desempate por fecha desc). Se omiten los que no matchean nada.
 */
export function sugerirCandidatos(
  gasto: GastoParaVincular,
  cfdis: CfdiEntry[],
): CfdiEntry[] {
  return cfdis
    .filter(esRecibida)
    .map((c) => ({ c, score: puntuarCandidato(gasto, c) }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.c.fecha ?? '').localeCompare(a.c.fecha ?? ''),
    )
    .map((x) => x.c);
}

const SEARCH_FIELDS = ['emisorNombre', 'emisorRfc', 'serie', 'folio', 'uuid'] as const;

/** Búsqueda de una factura recibida por emisor, RFC, serie, folio o UUID. */
export function matchRecibidaQuery(c: CfdiEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return SEARCH_FIELDS.some((field) => {
    const value = c[field];
    return typeof value === 'string' && value.toLowerCase().includes(q);
  });
}

/** Proveedor (emisor de un CFDI recibido) deduplicado por RFC. */
export interface Proveedor {
  rfc: string;
  nombre: string | null;
}

/**
 * Deriva los proveedores únicos (emisores de CFDI recibidos), deduplicados por
 * RFC y ordenados por nombre (fallback RFC). Un mismo RFC con distinto nombre
 * conserva el primer nombre no-nulo. Sirve para el buscador de proveedores del
 * form de "pedir factura" (issue #262).
 */
export function deriveProveedores(cfdis: CfdiEntry[]): Proveedor[] {
  const byRfc = new Map<string, string | null>();
  for (const c of cfdis) {
    if (!esRecibida(c)) continue;
    const rfc = c.emisorRfc?.trim();
    if (!rfc) continue;
    const nombre = c.emisorNombre?.trim() || null;
    const existing = byRfc.get(rfc);
    if (existing === undefined) byRfc.set(rfc, nombre);
    else if (existing === null && nombre !== null) byRfc.set(rfc, nombre);
  }
  return [...byRfc.entries()]
    .map(([rfc, nombre]) => ({ rfc, nombre }))
    .sort((a, b) => (a.nombre ?? a.rfc).localeCompare(b.nombre ?? b.rfc));
}
