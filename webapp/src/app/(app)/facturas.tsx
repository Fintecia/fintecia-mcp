import { useEffect, useRef, useState } from 'react';
import { ScrollView, View, Pressable, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { usePeriod } from '@/lib/period-context';
import { periodRange, inRange } from '@/lib/period';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { ListToolbar } from '@/components/ListToolbar';
import { ShowMoreButton } from '@/components/ShowMoreButton';
import { useListQuery } from '@/lib/list';
import { fetchApi } from '@/lib/api';
import { useAutoDownload } from '@/lib/autoDownload';
import { matchesFacturaDirection, type CfdiEntry, type FacturaDirection } from '@/lib/cfdi';
import { formatMxn } from '@/lib/money';

/**
 * Facturas (S6) — listado de CFDI descargados del SAT, leído 100% de la
 * máquina (índice local, sin backend). Modo `client` de `useListQuery`: el
 * índice se carga entero una vez y el search + chips + paginación corren en
 * memoria (el universo es chico y ya está local).
 */

const PAGE_SIZE = 25;

/**
 * Tope del índice local de CFDI que se carga en una sola leída.
 *
 * El modo es `client` (issue #260 / W9): `loadAll` baja el índice completo del
 * RFC y el search + chips + paginación corren en memoria. El universo es
 * local-chico — los CFDI ya descargados a la máquina por UN contribuyente
 * (unas pocas miles como máximo, incluso con descargas mensuales de varios
 * años) — así que paginar contra el backend no aporta. Este tope reemplaza el
 * `limit: 100000` mágico ("sin límite") por una red de seguridad explícita
 * contra un índice patológico; en la práctica no debería alcanzarse.
 */
const MAX_LOCAL_CFDI = 5000;

// Campos de búsqueda (espejo del `matchesQuery` del MCP, ahora client-side).
const SEARCH_FIELDS = ['emisorNombre', 'receptorNombre', 'serie', 'folio', 'uuid'] as const;

function matchesQuery(entry: CfdiEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return SEARCH_FIELDS.some((field) => {
    const value = entry[field];
    return typeof value === 'string' && value.toLowerCase().includes(q);
  });
}

export default function FacturasScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();
  const { periodKey } = usePeriod();
  const range = periodRange(periodKey);
  const { status: downloadStatus, refresh: refreshDownload } = useAutoDownload();

  // Link "nuevas" desde la notificación de descarga (issue #261): llega con
  // `?nuevas=<requestKey>` y filtra SOLO las facturas de esa corrida. Estado
  // local (no chip persistente): el usuario puede volver a "Todas".
  const { nuevas } = useLocalSearchParams<{ nuevas?: string }>();
  const [newRequestKey, setNewRequestKey] = useState<string | null>(
    typeof nuevas === 'string' && nuevas.trim() !== '' ? nuevas : null,
  );

  const list = useListQuery<CfdiEntry, FacturaDirection>(
    {
      mode: 'client',
      loadAll: async () => {
        // Carga todo el índice local del RFC (acotado por lo descargado).
        const res = await fetchApi('/api/cfdi', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ rfc: rfc ?? '', limit: MAX_LOCAL_CFDI }),
        });
        if (!res.ok) throw new Error(`cfdi falló: ${res.status}`);
        const data = (await res.json()) as { cfdis?: CfdiEntry[] };
        return data.cfdis ?? [];
      },
      matches: (item, query, direction) =>
        matchesQuery(item, query) &&
        matchesFacturaDirection(item, direction) &&
        (newRequestKey === null || item.requestKey === newRequestKey) &&
        inRange(item.fecha, range),
    },
    'todas',
    { pageSize: PAGE_SIZE, key: rfc },
  );

  const chips = [
    { value: 'todas' as const, label: 'Todas' },
    { value: 'recibidas' as const, label: 'Recibidas' },
    { value: 'emitidas' as const, label: 'Emitidas' },
    { value: 'pendientes' as const, label: 'Pendientes de pago' },
  ];

  // Estado de la descarga (issue #257): banner de progreso + recarga de la
  // lista cuando una corrida termina.
  const reload = list.reload;
  const downloadRunning = downloadStatus?.state === 'running';
  const downloadBanner = downloadRunning
    ? downloadStatus?.runningPhase === 'upload'
      ? 'Se está procesando una descarga…'
      : 'Se está corriendo una descarga…'
    : null;

  // Polling mientras corre, para reflejar el estado en pantalla.
  useEffect(() => {
    if (!downloadRunning) return;
    const t = setInterval(() => void refreshDownload(), 5000);
    return () => clearInterval(t);
  }, [downloadRunning, refreshDownload]);

  // Al terminar una corrida (running → idle), recargá la lista de CFDI.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !downloadRunning) reload();
    wasRunning.current = downloadRunning;
  }, [downloadRunning, reload]);

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/facturacion'))} />
        </HeaderLeft>
        <HeaderTitle>Facturas</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-4 text-sm">
          {rfc ? `RFC: ${rfc} · ` : ''}CFDI descargados en esta máquina (sin salir de aquí).
        </Text>

        <ListToolbar
          query={list.query}
          onQueryChange={list.setQuery}
          searchPlaceholder="Buscar por emisor, receptor, serie, folio o UUID"
          chips={chips}
          filter={list.filter}
          onFilterChange={list.setFilter}
        />

        {list.error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">{list.error}</Text>
        ) : null}

        {downloadBanner ? (
          <Text variant="small" className="mb-4 rounded-lg bg-secondary p-3 text-foreground">{downloadBanner}</Text>
        ) : null}

        {newRequestKey ? (
          <Pressable
            onPress={() => setNewRequestKey(null)}
            className="mb-4 flex-row items-center justify-between gap-3 rounded-lg bg-secondary p-3"
            accessibilityRole="button"
          >
            <Text variant="small" className="flex-1 text-foreground">
              Mostrando solo las facturas de la última descarga.
            </Text>
            <Text variant="small" className="font-semibold text-primary">Ver todas</Text>
          </Pressable>
        ) : null}

        {list.loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : list.items.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {newRequestKey
              ? 'No hay facturas nuevas en la última descarga.'
              : list.query
                ? 'Sin resultados para tu búsqueda.'
                : list.filter === 'pendientes'
                  ? 'No hay facturas PPD pendientes de pago.'
                  : downloadRunning
                    ? 'Todavía no hay CFDI. La descarga está en curso.'
                    : 'No hay facturas descargadas.'}
          </Text>
        ) : (
          <View className="gap-3">
            {list.items.map((c) => (
              <FacturaRow key={c.uuid} c={c} onPress={() => router.push({ pathname: '/factura', params: { uuid: c.uuid } })} />
            ))}
            <ShowMoreButton hasMore={list.hasMore} remaining={list.remaining} onLoadMore={list.loadMore} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function FacturaRow({ c, onPress }: { c: CfdiEntry; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className="rounded-2xl border border-border bg-card p-4"
      accessibilityRole="button"
    >
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-[15px] font-bold text-foreground" numberOfLines={1}>
            {c.emisorNombre ?? c.emisorRfc}
          </Text>
          <Text variant="muted" className="mt-0.5 text-xs">
            {c.fecha?.slice(0, 10) ?? '—'} · {c.tipo === 'emitidos' ? 'Emitida' : 'Recibida'}
          </Text>
          <Text variant="muted" className="mt-0.5 text-xs">
            {c.serie && c.folio ? `${c.serie}-${c.folio} · ` : ''}{c.uuid}
          </Text>
        </View>
        <Text className="text-[15px] font-bold text-foreground">{formatMxn(c.total)}</Text>
      </View>
    </Pressable>
  );
}
