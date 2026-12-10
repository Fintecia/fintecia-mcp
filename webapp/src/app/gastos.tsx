import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';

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
  const { rfc } = useLocalSearchParams<{ rfc: string }>();
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/gastos', {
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
      const res = await fetch('/api/gastos', {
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
      const res = await fetch('/api/gastos', {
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
    <View key={g.id} className="rounded-2xl border border-[#E5E7EB] bg-white p-4">
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-[15px] font-bold text-[#1F2937]">{g.concepto}</Text>
          {g.proveedorNombre ? (
            <Text className="mt-0.5 text-sm text-[#6B7280]">{g.proveedorNombre}</Text>
          ) : null}
          {g.fecha ? (
            <Text className="mt-0.5 text-xs text-[#6B7280]">{g.fecha}</Text>
          ) : null}
        </View>
        <Text className="text-[15px] font-bold text-[#1F2937]">{money(g.monto)}</Text>
      </View>
      <Pressable
        onPress={() => marcar(action, g.id)}
        disabled={mutatingId === g.id}
        className="mt-3 items-center rounded-[10px] border border-[#0B57D0] py-2 active:bg-[#EDF3FC]"
      >
        {mutatingId === g.id ? (
          <ActivityIndicator size="small" color="#0B57D0" />
        ) : (
          <Text className="text-sm font-semibold text-[#0B57D0]">{actionLabel}</Text>
        )}
      </Pressable>
    </View>
  );

  return (
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <Text className="text-[22px] font-bold text-[#1F2937]">Pedir factura</Text>
        <Text className="mb-6 text-sm text-[#6B7280]">RFC: {rfc}</Text>

        {error ? (
          <Text className="mb-4 rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">
            {error}
          </Text>
        ) : null}

        <View className="mb-6 gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <Text className="text-sm font-bold text-[#1F2937]">Registrar gasto</Text>
          <TextInput
            value={form.concepto}
            onChangeText={(t) => setForm((f) => ({ ...f, concepto: t }))}
            placeholder="Concepto (ej. Papelería)"
            autoCorrect={false}
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
          />
          <TextInput
            value={form.monto}
            onChangeText={(t) => setForm((f) => ({ ...f, monto: t }))}
            placeholder="Monto (MXN)"
            keyboardType="decimal-pad"
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
          />
          <TextInput
            value={form.proveedorNombre}
            onChangeText={(t) => setForm((f) => ({ ...f, proveedorNombre: t }))}
            placeholder="Proveedor (opcional)"
            autoCapitalize="words"
            autoCorrect={false}
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
          />
          <Pressable
            onPress={create}
            disabled={saving}
            className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
          >
            {saving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="text-[15px] font-semibold text-white">Registrar</Text>
            )}
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : gastos.length === 0 ? (
          <Text className="mt-8 text-center text-sm text-[#6B7280]">
            No tienes gastos todavía.
          </Text>
        ) : (
          <View className="gap-6">
            {pendientes.length > 0 ? (
              <View className="gap-3">
                <Text className="text-sm font-bold text-[#6B7280]">Pendientes de factura</Text>
                {pendientes.map((g) => renderGasto(g, 'Marcar recibida', 'markRecibida'))}
              </View>
            ) : null}
            {recibidas.length > 0 ? (
              <View className="gap-3">
                <Text className="text-sm font-bold text-[#1B873B]">Factura recibida</Text>
                {recibidas.map((g) => renderGasto(g, 'Deshacer', 'desmarcar'))}
              </View>
            ) : null}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
