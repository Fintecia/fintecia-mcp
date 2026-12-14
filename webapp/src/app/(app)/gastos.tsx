import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { resolveActiveRfc } from '@/lib/active-rfc';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';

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

const EMPTY_FORM = {
  concepto: '',
  monto: '',
  proveedorNombre: '',
};

const money = (n: number) => `$ ${n.toFixed(2)}`;

/**
 * "Pedir factura" (webapp): el receptor registra gastos y sigue el estado de
 * la factura del proveedor. Lee/crea/actualiza vía `POST /api/gastos`
 * (same-origin, el MCP reenvía al backend `POST /api/v1/mcp/gastos`).
 */
export default function GastosScreen() {
  const { rfc: rfcParam } = useLocalSearchParams<{ rfc: string }>();
  const rfc = resolveActiveRfc(rfcParam);
  const router = useRouter();
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
      setGastos(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e) {
      setError(`No se pudo listar: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [rfc]);

  useEffect(() => {
    // Fetch inicial al montar. El setState ocurre tras el await (no síncrono
    // en el cuerpo del effect); el patrón es intencional para una SPA simple.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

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
      await load();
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
      setGastos((prev) => prev.map((g) => (g.id === gastoId ? data : g)));
    } catch (e) {
      setError(`No se pudo actualizar: ${String(e)}`);
    } finally {
      setMutatingId(null);
    }
  };

  const pendientes = gastos.filter((g) => g.estadoFactura === 'pendiente_factura');
  const recibidas = gastos.filter((g) => g.estadoFactura === 'factura_recibida');

  const renderGasto = (
    g: Gasto,
    actionLabel: string,
    action: 'markRecibida' | 'desmarcar',
  ) => (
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
        onPress={() => marcar(action, g.id)}
      >
        {actionLabel}
      </Button>
    </View>
  );

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton label="←" onPress={() => (router.canGoBack() ? router.back() : router.replace("/dashboard"))} />
        </HeaderLeft>
        <HeaderTitle>Pedir factura</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC: {rfc}</Text>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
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

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : gastos.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No tienes gastos todavía.
          </Text>
        ) : (
          <View className="gap-6">
            {pendientes.length > 0 ? (
              <View className="gap-3">
                <Text variant="muted" className="text-sm font-bold">Pendientes de factura</Text>
                {pendientes.map((g) => renderGasto(g, 'Marcar recibida', 'markRecibida'))}
              </View>
            ) : null}
            {recibidas.length > 0 ? (
              <View className="gap-3">
                <Text className="text-sm font-bold text-foreground">Factura recibida</Text>
                {recibidas.map((g) => renderGasto(g, 'Deshacer', 'desmarcar'))}
              </View>
            ) : null}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
