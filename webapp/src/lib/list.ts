import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Listado con buscador + filtro + paginación, parametrizado por MODO:
 *
 * - `client`: el universo ya está en memoria (`loadAll`). El search/filtro y la
 *   paginación corren en memoria (`matches` + `slice`). Para índices locales
 *   chicos (p. ej. los CFDI de la máquina).
 * - `server`: el universo vive en el backend (`loadPage`). El search (debounced)
 *   + filtro + paginación van al backend; la pantalla solo acumula las páginas
 *   que muestra y NUNCA baja el universo entero. Para catálogos que crecen
 *   (clientes, gastos, …).
 *
 * `options.key` es la clave del source (p. ej. el RFC activo): al cambiar, el
 * hook resetea la paginación y re-fetchea.
 */

export interface ListPage<T> {
  items: T[];
  hasMore: boolean;
}

export type ListSource<T, F> =
  | {
      mode: "client";
      /** Devuelve el set completo (se carga una vez). */
      loadAll: () => Promise<T[]>;
      /** True si `item` matchea el `query` normalizado y el `filter`. */
      matches: (item: T, query: string, filter: F) => boolean;
    }
  | {
      mode: "server";
      /** Devuelve UNA página para (query, filter, page). El backend filtra el universo. */
      loadPage: (args: {
        query: string;
        filter: F;
        page: number;
        pageSize: number;
      }) => Promise<ListPage<T>>;
    };

export interface ListQueryOptions {
  pageSize?: number;
  /** Solo aplica al modo `server` (debounce del search). */
  debounceMs?: number;
  /** Clave del source (p. ej. RFC activo). Al cambiar → reset + refetch. */
  key?: unknown;
}

export interface ListQuery<T, F> {
  items: T[];
  query: string;
  setQuery: (q: string) => void;
  filter: F;
  setFilter: (f: F) => void;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  /** Items aún no mostrados (solo se conoce en modo `client`). */
  remaining?: number;
  loadMore: () => void;
  reload: () => void;
}

export function useListQuery<T, F>(
  source: ListSource<T, F>,
  initialFilter: F,
  options: ListQueryOptions = {},
): ListQuery<T, F> {
  const { pageSize = 25, debounceMs = 250, key } = options;

  const [query, setQueryState] = useState("");
  const [filter, setFilterState] = useState<F>(initialFilter);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── client mode: set completo + conteo visible ──
  const [all, setAll] = useState<T[]>([]);
  const [visibleCount, setVisibleCount] = useState(pageSize);

  // ── server mode: página actual + acumulado ──
  const [page, setPage] = useState(0);
  const [serverItems, setServerItems] = useState<T[]>([]);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [reloadKey, setReloadKey] = useState(0);

  // Última versión del source (solo para effects): se sincroniza post-render
  // para no re-fetchear por la identidad del objeto inline. Declarado antes de
  // los effects de fetch para que estos lean el source más reciente.
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });

  const isClient = source.mode === "client";

  // Al cambiar `key` (p. ej. RFC): resetear paginación y refetch. Saltea el mount.
  const firstRunRef = useRef(true);
  useEffect(() => {
    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }
    setPage(0);
    setVisibleCount(pageSize);
    setServerItems([]);
    setReloadKey((k) => k + 1);
  }, [key, pageSize]);

  // ── client mode: cargar el set completo (mount + reload + key change) ──
  useEffect(() => {
    if (sourceRef.current.mode !== "client") return;
    let cancelled = false;
    setLoading(true);
    sourceRef.current
      .loadAll()
      .then((data) => {
        if (cancelled) return;
        setAll(data);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // ── server mode: debounce del query ──
  useEffect(() => {
    if (sourceRef.current.mode !== "server") return;
    const t = setTimeout(() => setDebouncedQuery(query), debounceMs);
    return () => clearTimeout(t);
  }, [query, debounceMs]);

  // ── server mode: fetch de una página ──
  useEffect(() => {
    if (sourceRef.current.mode !== "server") return;
    let cancelled = false;
    setLoading(true);
    sourceRef.current
      .loadPage({ query: debouncedQuery, filter, page, pageSize })
      .then((res) => {
        if (cancelled) return;
        setServerItems((prev) => (page === 0 ? res.items : [...prev, ...res.items]));
        setServerHasMore(res.hasMore);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, filter, page, reloadKey, pageSize]);

  const setQuery = useCallback(
    (q: string) => {
      setQueryState(q);
      if (sourceRef.current.mode === "server") setPage(0);
      else setVisibleCount(pageSize);
    },
    [pageSize],
  );

  const setFilter = useCallback(
    (f: F) => {
      setFilterState(f);
      if (sourceRef.current.mode === "server") setPage(0);
      else setVisibleCount(pageSize);
    },
    [pageSize],
  );

  const loadMore = useCallback(() => {
    if (sourceRef.current.mode === "server") setPage((p) => p + 1);
    else setVisibleCount((v) => v + pageSize);
  }, [pageSize]);

  const reload = useCallback(() => {
    setReloadKey((k) => k + 1);
    setPage(0);
    setVisibleCount(pageSize);
    setServerItems([]);
  }, [pageSize]);

  // Render-time (solo `client`): filtra el set completo en memoria.
  const clientFiltered = isClient ? all.filter((item) => source.matches(item, query, filter)) : [];
  const clientItems = clientFiltered.slice(0, visibleCount);
  const clientHasMore = clientFiltered.length > visibleCount;

  return {
    items: isClient ? clientItems : serverItems,
    query,
    setQuery,
    filter,
    setFilter,
    loading,
    error,
    hasMore: isClient ? clientHasMore : serverHasMore,
    remaining: isClient ? clientFiltered.length - clientItems.length : undefined,
    loadMore,
    reload,
  };
}
