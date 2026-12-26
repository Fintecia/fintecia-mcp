/**
 * Candidatos a clientes derivados de los CFDI emitidos locales (FEP #220 S1).
 *
 * Los receptores de tus facturas EMITIDAS son tus clientes. Desde el índice
 * local de CFDI (metadata, sin tocar la nube) derivamos la lista de RFCs
 * distintos + su razón social. El usuario confirma/cura cuáles agrega (no se
 * auto-crean). Los `recibidos` NO son clientes (son proveedores, otro catálogo).
 */

import type { CfdiIndexEntry } from "./cfdiIndex.js";

export interface ClientCandidate {
  rfc: string;
  nombre: string | null;
}

/**
 * Deriva candidatos (RFC distintos + razón social) desde los CFDI EMITIDOS.
 * Prefiere la razón social no-nula más reciente de cada RFC (el índice está
 * ordenado por fecha ascendente; la última no-nula gana).
 */
export function deriveClientCandidates(
  entries: CfdiIndexEntry[],
): ClientCandidate[] {
  const byRfc = new Map<string, string | null>();
  for (const e of entries) {
    if (e.tipo !== "emitidos") continue;
    if (!e.receptorRfc) continue;
    // La última razón social no-nula gana (el índice va por fecha ascendente).
    if (e.receptorNombre !== null) {
      byRfc.set(e.receptorRfc, e.receptorNombre);
    } else if (!byRfc.has(e.receptorRfc)) {
      byRfc.set(e.receptorRfc, null);
    }
  }
  return [...byRfc.entries()]
    .map(([rfc, nombre]) => ({ rfc, nombre }))
    .sort((a, b) => a.rfc.localeCompare(b.rfc));
}

/**
 * Filtra candidatos cuyo RFC (normalizado upper) esté en `excludeRfcs`.
 * Combina los dos motivos de exclusión del endpoint `/api/candidates`:
 * clientes YA registrados (dedupe, W3) y RFCs ignorados (dismiss, W4).
 */
export function filterCandidates(
  candidates: ClientCandidate[],
  excludeRfcs: Set<string>,
): ClientCandidate[] {
  const exclude = new Set(
    [...excludeRfcs].map((r) => r.trim().toUpperCase()).filter((r) => r !== ""),
  );
  return candidates.filter((c) => !exclude.has(c.rfc.trim().toUpperCase()));
}

/**
 * Deriva candidatos + aplica el dedupe en UNA sola fuente, compartida por el
 * tool `fintecia_client_candidates` y el endpoint `/api/candidates`. El tool
 * excluye los RFCs ignorados (locales); la webapp además los ya registrados.
 */
export function derivarCandidatos(
  entries: CfdiIndexEntry[],
  excludeRfcs: Set<string>,
): ClientCandidate[] {
  return filterCandidates(deriveClientCandidates(entries), excludeRfcs);
}
