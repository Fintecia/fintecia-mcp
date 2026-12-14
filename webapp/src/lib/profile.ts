/**
 * Perfil fiscal del taxpayer (S3) — lectura vía el MCP (proxy `/api/profile`).
 *
 * El MCP reenvía al backend `/api/v1/mcp/profile` (por uid) y devuelve los
 * taxpayers vinculados con razón social, regimen(es) y C.P. La webapp busca el
 * que coincide con el RFC activo. Sin caché local: son datos del taxpayer que
 * pueden cambiar en el backend (regimenes), se releen por pantalla.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";

export interface TaxpayerProfile {
  taxpayerId: string;
  rfc: string | null;
  nombre: string | null;
  razonSocial: string | null;
  regimenFiscal: string | null;
  regimenesFiscales: string[] | null;
  codigoPostal: string | null;
}

export interface ProfileState {
  profile: TaxpayerProfile | null;
  loading: boolean;
  error: string | null;
}

export interface ProfileListState {
  taxpayers: TaxpayerProfile[];
  loading: boolean;
  error: string | null;
}

/** Lista los taxpayers vinculados del backend (selector de la top bar). */
export function useProfileList(): ProfileListState {
  const [state, setState] = useState<ProfileListState>({
    taxpayers: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/profile", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) throw new Error(`profile falló: ${res.status}`);
        const data = (await res.json()) as { taxpayers?: TaxpayerProfile[] };
        if (!cancelled) setState({ taxpayers: data.taxpayers ?? [], loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ taxpayers: [], loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

/** Busca el taxpayer cuyo RFC coincide con `rfc` (null si no está vinculado). */
export function useProfile(rfc: string | null | undefined): ProfileState {
  const [state, setState] = useState<ProfileState>({
    profile: null,
    loading: !!(rfc ?? "").trim(),
    error: null,
  });

  useEffect(() => {
    const target = (rfc ?? "").trim().toUpperCase();
    if (!target) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/profile", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) throw new Error(`profile falló: ${res.status}`);
        const data = (await res.json()) as { taxpayers?: TaxpayerProfile[] };
        const list = data.taxpayers ?? [];
        const found = list.find((t) => (t.rfc ?? "").toUpperCase() === target) ?? null;
        if (!cancelled) setState({ profile: found, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ profile: null, loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc]);

  return state;
}
