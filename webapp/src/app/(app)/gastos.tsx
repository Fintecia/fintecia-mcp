import { useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { ListToolbar } from '@/components/ListToolbar';
import { ShowMoreButton } from '@/components/ShowMoreButton';
import { useListQuery } from '@/lib/list';

interface Gasto {
  id: string;
  taxpayerId: string;
  concepto: string;
  monto: number;
  proveedorRfc?: string;
  proveedorNombre?: string;
  fecha?: string;
  estadoFactura: 'pendiente_factura' | 'factura_recibida';
  createdAt: string;
  updatedAt: string;
}

type EstadoFilter = 'todas' | 'pendiente_factura' | 'factura_recibida';

const EMPTY_FORM = {
  concepto: '',
  monto: '',
  proveedorNombre: '',
};

const PAGE_SIZE = 25;

const money = (n: number) => `$ ${n.toFixed(2)}`;

/**
 * "Pedir factura" (webapp): el receptor registra gastos y sigue el estado de
 * la factura del proveedor. Modo `server` de `useListQuery`: search + chips de
 * estado + paginación van al backend (`POST /api/gastos` → `listPage`).
 */
export default function GastosScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();

  const list = useListQuery<Gasto, EstadoFilter>(
    {
      mode: 'server',
      loadPage: async ({ query, filter, page, pageSize }) => {
        const res = await fetchApi('/api/gastos', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            taxpayerRfc: rfc,
            action: 'listPage',
            query,
            page,
            pageSize,
            estadoFactura: filter === 'todas' ? undefined : filter,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
        return {
          items: Array.isArray(data.items) ? data.items : [],
          hasMore: data.hasMore === true,
        };
      },
    },
    'todas',
    { pageSize: PAGE_SIZE, key: rfc },
  );

  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    const monto = Number(form.monto);
    if (
      !form.concepto.trim() ||
      !form.monto.trim() ||
      !Number.isFinite(monto) ||
      monto <= 0
    ) {
      setError('Completa el concepto y un monto mayor a cero.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxpayerRfc: rfc,
          action: 'create',
          concepto: form.concepto.trim(),
          monto,
          proveedorNombre: form.proveedorNombre.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo crear');
      setForm(EMPTY_FORM);
      list.reload();
    } catch (e) {
      setError(`No se pudo crear: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const marcar = async (action: 'markRecibida' | 'desmarcar', gastoId: string) => {
    setMutatingId(gastoId);
    setError(null);
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action, gastoId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo actualizar');
      list.reload();
    } catch (e) {
      setError(`No se pudo actualizar: ${String(e)}`);
    } finally {
      setMutatingId(null);
    }
  };

  const chips = [
    { value: 'todas' as const, label: 'Todas' },
    { value: 'pendiente_factura' as const, label: 'Pendientes' },
    { value: 'factura_recibida' as const, label: 'Recibidas' },
  ];

  const renderGasto = (g: Gasto) => {
    const pendiente = g.estadoFactura === 'pendiente_factura';
    return (
      <View key={g.id} className="rounded-2xl border border-border bg-card p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[15px] font-bold text-foreground">{g.concepto}</Text>
            {g.proveedorNombre ? (
              <Text variant="muted" className="mt-0.5 text-sm">{g.proveedorNombre}</Text>
            ) : null}
            {g.fecha ? (
              <Text variant="muted" className="mt-0.5 text-xs">{g.fecha}</Text>
            ) : null}
          </View>
          <Text className="text-[15px] font-bold text-foreground">{money(g.monto)}</Text>
        </View>
        <Button
          variant="outline"
          size="sm"
          loading={mutatingId === g.id}
          textClassName="text-sm font-semibold"
          className="mt-3"
          onPress={() => marcar(pendiente ? 'markRecibida' : 'desmarcar', g.id)}
        >
          {pendiente ? 'Marcar recibida' : 'Deshacer'}
        </Button>
      </View>
    );
  };

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Pedir factura</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC: {rfc}</Text>

        {error || list.error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error ?? list.error}
          </Text>
        ) : null}

        <View className="mb-6 gap-3 rounded-2xl border border-border bg-card p-5">
          <Text className="text-sm font-bold text-foreground">Registrar gasto</Text>
          <Input
            value={form.concepto}
            onChangeText={(t) => setForm((f) => ({ ...f, concepto: t }))}
            placeholder="Concepto (ej. Papelería)"
            autoCorrect={false}
          />
          <Input
            value={form.monto}
            onChangeText={(t) => setForm((f) => ({ ...f, monto: t }))}
            placeholder="Monto (MXN)"
            keyboardType="decimal-pad"
          />
          <Input
            value={form.proveedorNombre}
            onChangeText={(t) => setForm((f) => ({ ...f, proveedorNombre: t }))}
            placeholder="Proveedor (opcional)"
            autoCapitalize="words"
            autoCorrect={false}
          />
          <Button onPress={create} loading={saving} textClassName="text-[15px] font-semibold">
            Registrar
          </Button>
        </View>

        <ListToolbar
          query={list.query}
          onQueryChange={list.setQuery}
          searchPlaceholder="Buscar por concepto o proveedor"
          chips={chips}
          filter={list.filter}
          onFilterChange={list.setFilter}
        />

        {list.loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : list.items.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {list.query ? 'Sin resultados para tu búsqueda.' : 'No tienes gastos todavía.'}
          </Text>
        ) : (
          <View className="gap-3">
            {list.items.map((g) => renderGasto(g))}
            <ShowMoreButton hasMore={list.hasMore} onLoadMore={list.loadMore} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}
