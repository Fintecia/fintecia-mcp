/**
 * Catálogos SAT para la webapp — caché compartida.
 *
 * Estrategia (reduce llamadas al backend, mínimo impacto de performance):
 *   - memoria (singleton) → lectura instantánea, sin re-render en cascada.
 *   - localStorage → persiste entre reloads/sesiones (fallback frío).
 *   - TTL 24h → re-fetch solo cuando expira.
 *   - fetch lazy + dedup → UNA llamada por TTL, no por pantalla ni sesión.
 *
 * Los catálogos son públicos y estáticos (data del SAT); el MCP los proxea
 * desde `/api/catalogos`.
 */

import { useEffect, useState } from "react";
import type { ComboboxOption } from "@/components/ui/combobox";

export interface CatalogoItem {
  clave: string;
  descripcion: string;
}

export interface Catalogos {
  regimenFiscal: CatalogoItem[];
  regimenFiscalPf: string[];
  usoCfdi: CatalogoItem[];
  metodoPago: CatalogoItem[];
  formaPago: CatalogoItem[];
  tipoComprobante: CatalogoItem[];
  claveUnidad: CatalogoItem[];
}

const STORAGE_KEY = "fintecia:catalogos:v1";
const TTL_MS = 24 * 60 * 60 * 1000;

let memoryCache: Catalogos | null = null;
let pending: Promise<Catalogos> | null = null;

function readStored(): { data: Catalogos; ts: number } | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data?: Catalogos; ts?: number };
    if (!parsed.data || typeof parsed.ts !== "number") return null;
    return { data: parsed.data, ts: parsed.ts };
  } catch {
    return null;
  }
}

function writeStored(data: Catalogos): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, ts: Date.now() }));
  } catch {
    // storage no disponible (modo incógnito, cuota): solo memoria.
  }
}

async function fetchCatalogos(): Promise<Catalogos> {
  const res = await fetch("/api/catalogos", { method: "POST" });
  if (!res.ok) throw new Error(`catalogos falló: ${res.status}`);
  const body = (await res.json()) as { catalogos?: Catalogos };
  if (!body.catalogos) throw new Error("catalogos: shape inválido");
  return body.catalogos;
}

/** Memoria → localStorage (dentro TTL) → fetch. Dedup de fetches concurrentes. */
async function getCatalogos(): Promise<Catalogos> {
  if (memoryCache) return memoryCache;

  const stored = readStored();
  if (stored && Date.now() - stored.ts < TTL_MS) {
    memoryCache = stored.data;
    return memoryCache;
  }

  if (!pending) {
    pending = fetchCatalogos()
      .then((data) => {
        memoryCache = data;
        writeStored(data);
        return data;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export interface CatalogosState {
  catalogos: Catalogos | null;
  loading: boolean;
  error: string | null;
}

/** Lee los catálogos (cacheado). Devuelve `catalogos` null mientras carga. */
export function useCatalogos(): CatalogosState {
  const [state, setState] = useState<CatalogosState>({
    catalogos: memoryCache,
    loading: memoryCache === null,
    error: null,
  });

  useEffect(() => {
    if (memoryCache) return;
    let cancelled = false;
    getCatalogos()
      .then((data) => {
        if (!cancelled) setState({ catalogos: data, loading: false, error: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ catalogos: null, loading: false, error: String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

/** Convierte `{ clave, descripcion }` (catálogo SAT) a `ComboboxOption`. */
export function toComboboxOptions(items: CatalogoItem[]): ComboboxOption[] {
  return items.map((o) => ({
    value: o.clave,
    label: o.descripcion ? `${o.clave} · ${o.descripcion}` : o.clave,
  }));
}
