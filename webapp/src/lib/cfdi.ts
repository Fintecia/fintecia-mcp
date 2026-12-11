/**
 * CFDI locales (S6) — lee `/api/cfdi` y `/api/cfdi-detail` del MCP.
 *
 * 100% de la máquina: el MCP lee el índice local (`~/.fintecia/mcp/cfdi-index.json`)
 * y el XML crudo de los zips de DescargaMasiva. Sin backend.
 */

import { useEffect, useState } from "react";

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
  tipo: string;
}

export interface CfdiListState {
  cfdis: CfdiEntry[];
  loading: boolean;
  error: string | null;
}

export function useCfdiList(query?: string): CfdiListState {
  const [state, setState] = useState<CfdiListState>({
    cfdis: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/cfdi", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: query ?? "", limit: 200 }),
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
  }, [query]);

  return state;
}

export interface CfdiDetailState {
  entry: CfdiEntry | null;
  xml: string | null;
  loading: boolean;
  error: string | null;
}

export function useCfdiDetail(uuid: string | null | undefined): CfdiDetailState {
  const [state, setState] = useState<CfdiDetailState>({
    entry: null,
    xml: null,
    loading: !!(uuid ?? "").trim(),
    error: null,
  });

  useEffect(() => {
    const target = (uuid ?? "").trim();
    if (!target) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/cfdi-detail", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ uuid: target }),
        });
        if (!res.ok) throw new Error(`cfdi detail falló: ${res.status}`);
        const data = (await res.json()) as { entry?: CfdiEntry; xml?: string };
        if (!cancelled)
          setState({ entry: data.entry ?? null, xml: data.xml ?? null, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ entry: null, xml: null, loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uuid]);

  return state;
}
