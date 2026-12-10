import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

interface Reminder {
  id: string;
  taxpayerId: string;
  type: 'corte_comercial' | 'corte_legal';
  corte: string;
  gastosPendientes: number;
  createdAt: string;
}

const LABEL: Record<Reminder['type'], string> = {
  corte_comercial: 'Corte comercial (fin de mes)',
  corte_legal: 'Cierre del ejercicio (31-dic)',
};

/**
 * Recordatorios de vencimiento (FEP #204, T8/S8). Lista los recordatorios
 * generados por el scheduler del backend vía `POST /api/reminders` (same-origin,
 * el MCP reenvía al backend `POST /api/v1/mcp/reminders`).
 */
export default function RemindersScreen() {
  const { rfc } = useLocalSearchParams<{ rfc: string }>();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/reminders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
      setReminders(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e) {
      setError(`No se pudo listar: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [rfc]);

  useEffect(() => {
    // Fetch inicial al montar (mismo patrón que gastos.tsx).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <Text className="text-[22px] font-bold text-[#1F2937]">Recordatorios</Text>
        <Text className="mb-6 text-sm text-[#6B7280]">RFC: {rfc}</Text>

        {error ? (
          <Text className="mb-4 rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">
            {error}
          </Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : reminders.length === 0 ? (
          <Text className="mt-8 text-center text-sm text-[#6B7280]">
            No tienes recordatorios pendientes.
          </Text>
        ) : (
          <View className="gap-3">
            {reminders.map((r) => (
              <View
                key={r.id}
                className="rounded-2xl border border-[#E5E7EB] bg-white p-4"
              >
                <Text className="text-[15px] font-bold text-[#1F2937]">
                  {LABEL[r.type]}
                </Text>
                <Text className="mt-1 text-sm text-[#6B7280]">
                  Corte: {r.corte}
                </Text>
                <Text className="mt-1 text-sm text-[#B45309]">
                  {r.gastosPendientes} gasto(s) pendiente(s) de factura
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
