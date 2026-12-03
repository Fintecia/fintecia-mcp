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
    const existing = byRfc.get(e.receptorRfc);
    // Primer registro, o rellena el nombre si antes estaba vacío.
    if (existing === undefined || (existing === null && e.receptorNombre !== null)) {
      byRfc.set(e.receptorRfc, e.receptorNombre);
    }
  }
  return [...byRfc.entries()]
    .map(([rfc, nombre]) => ({ rfc, nombre }))
    .sort((a, b) => a.rfc.localeCompare(b.rfc));
}
