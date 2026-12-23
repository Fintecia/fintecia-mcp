/**
 * CFDI locales (S6) — lee `/api/cfdi` y `/api/cfdi-detail` del MCP.
 *
 * 100% de la máquina: el MCP lee el índice local (`~/.fintecia/mcp/cfdi-index.json`)
 * y el XML crudo de los zips de DescargaMasiva. Sin backend.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";

export interface CfdiEntry {
  uuid: string;
  emisorNombre: string | null;
  receptorNombre: string | null;
  emisorRfc: string;
  receptorRfc: string;
  serie: string | null;
  folio: string | null;
  fecha: string;
  total: number;
  tipoDeComprobante: string;
  /** Método de pago (PUE/PPD); null para RECs y nómina (issue #258). */
  metodoPago: string | null;
  tipo: string;
  /** Clave del request de descarga (rfc + periodo). Base del filtro "nuevas" (#261). */
  requestKey: string;
}

/**
 * Filtros del listado de facturas (S6). `pendientes` = emitidas PPD
 * (`metodoPago === 'PPD'`) — la exclusión de "ya pagadas del todo" es un
 * follow-up (no se indexa `pagosComplemento` aún).
 */
export type FacturaDirection = 'todas' | 'recibidas' | 'emitidas' | 'pendientes';

/** Predicado de dirección del listado de facturas (modo `client`). */
export function matchesFacturaDirection(
  entry: CfdiEntry,
  direction: FacturaDirection,
): boolean {
  switch (direction) {
    case 'emitidas':
      return entry.tipo === 'emitidos';
    case 'recibidas':
      return entry.tipo !== 'emitidos';
    case 'pendientes':
      return entry.tipo === 'emitidos' && entry.metodoPago === 'PPD';
    case 'todas':
    default:
      return true;
  }
}

/** CFDI parseado (subconjunto de campos para el detalle, sin secretos). */
export interface CfdiDetailData {
  version: string;
  serie: string | null;
  folio: string | null;
  fecha: string;
  formaPago: string | null;
  subtotal: number;
  moneda: string;
  total: number;
  tipoDeComprobante: string;
  metodoPago: string | null;
  lugarExpedicion: string | null;
  emisorRfc: string;
  emisorNombre: string | null;
  emisorRegimenFiscal: string;
  receptorRfc: string;
  receptorNombre: string | null;
  receptorRegimenFiscalReceptor: string | null;
  receptorUsoCFDI: string | null;
  uuid: string;
  fechaTimbrado: string;
  estatus: "vigente" | "cancelado";
}

export interface CfdiListState {
  cfdis: CfdiEntry[];
  loading: boolean;
  error: string | null;
}

export function useCfdiList(query?: string, rfc?: string | null): CfdiListState {
  const [state, setState] = useState<CfdiListState>({
    cfdis: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/cfdi", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: query ?? "", limit: 200, rfc: rfc ?? "" }),
        });
        if (!res.ok) throw new Error(`cfdi falló: ${res.status}`);
        const data = (await res.json()) as { cfdis?: CfdiEntry[] };
        if (!cancelled) setState({ cfdis: data.cfdis ?? [], loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ cfdis: [], loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [query, rfc]);

  return state;
}

export interface CfdiDetailState {
  entry: CfdiEntry | null;
  xml: string | null;
  data: CfdiDetailData | null;
  loading: boolean;
  error: string | null;
}

export function useCfdiDetail(uuid: string | null | undefined): CfdiDetailState {
  const [state, setState] = useState<CfdiDetailState>({
    entry: null,
    xml: null,
    data: null,
    loading: !!(uuid ?? "").trim(),
    error: null,
  });

  useEffect(() => {
    const target = (uuid ?? "").trim();
    if (!target) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/cfdi-detail", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ uuid: target }),
        });
        if (!res.ok) throw new Error(`cfdi detail falló: ${res.status}`);
        const data = (await res.json()) as { entry?: CfdiEntry; xml?: string; data?: CfdiDetailData };
        if (!cancelled)
          setState({
            entry: data.entry ?? null,
            xml: data.xml ?? null,
            data: data.data ?? null,
            loading: false,
            error: null,
          });
      } catch (err) {
        if (!cancelled)
          setState({ entry: null, xml: null, data: null, loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uuid]);

  return state;
}
