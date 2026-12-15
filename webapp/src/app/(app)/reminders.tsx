import { ScrollView, View, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { fetchApi } from '@/lib/api';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { ListToolbar } from '@/components/ListToolbar';
import { ShowMoreButton } from '@/components/ShowMoreButton';
import { useListQuery } from '@/lib/list';

interface Reminder {
  id: string;
  taxpayerId: string;
  type: 'corte_comercial' | 'corte_legal';
  corte: string;
  gastosPendientes: number;
  createdAt: string;
}

type TipoFilter = 'todas' | 'corte_comercial' | 'corte_legal';

const LABEL: Record<Reminder['type'], string> = {
  corte_comercial: 'Corte comercial (fin de mes)',
  corte_legal: 'Cierre del ejercicio (31-dic)',
};

const PAGE_SIZE = 25;

/**
 * Recordatorios de vencimiento (FEP #204, T8/S8). Modo `client` de
 * `useListQuery`: son pocos por taxpayer, así que se cargan todos y el search +
 * chips de tipo corren en memoria.
 */
export default function RemindersScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();

  const list = useListQuery<Reminder, TipoFilter>(
    {
      mode: 'client',
      loadAll: async () => {
        const res = await fetchApi('/api/reminders', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
        return Array.isArray(data) ? data : [];
      },
      matches: (item, query, filter) => {
        const q = query.trim().toLowerCase();
        const label = LABEL[item.type];
        const matchQuery =
          !q || label.toLowerCase().includes(q) || item.corte.toLowerCase().includes(q);
        const matchTipo = filter === 'todas' || item.type === filter;
        return matchQuery && matchTipo;
      },
    },
    'todas',
    { pageSize: PAGE_SIZE, key: rfc },
  );

  const chips = [
    { value: 'todas' as const, label: 'Todas' },
    { value: 'corte_comercial' as const, label: 'Comercial' },
    { value: 'corte_legal' as const, label: 'Legal' },
  ];

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Recordatorios</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC: {rfc}</Text>

        {list.error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {list.error}
          </Text>
        ) : null}

        <ListToolbar
          query={list.query}
          onQueryChange={list.setQuery}
          searchPlaceholder="Buscar por tipo o corte"
          chips={chips}
          filter={list.filter}
          onFilterChange={list.setFilter}
        />

        {list.loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : list.items.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {list.query ? 'Sin resultados para tu búsqueda.' : 'No tienes recordatorios pendientes.'}
          </Text>
        ) : (
          <View className="gap-3">
            {list.items.map((r) => (
              <View key={r.id} className="rounded-2xl border border-border bg-card p-4">
                <Text className="text-[15px] font-bold text-foreground">{LABEL[r.type]}</Text>
                <Text variant="muted" className="mt-1 text-sm">Corte: {r.corte}</Text>
                <Text variant="muted" className="mt-1 text-sm">
                  {r.gastosPendientes} gasto(s) pendiente(s) de factura
                </Text>
              </View>
            ))}
            <ShowMoreButton hasMore={list.hasMore} remaining={list.remaining} onLoadMore={list.loadMore} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}
