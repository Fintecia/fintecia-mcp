import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { resolveActiveRfc } from '@/lib/active-rfc';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';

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
  const { rfc: rfcParam } = useLocalSearchParams<{ rfc: string }>();
  const rfc = resolveActiveRfc(rfcParam);
  const router = useRouter();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchApi('/api/reminders', {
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
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton label="←" onPress={() => (router.canGoBack() ? router.back() : router.replace("/dashboard"))} />
        </HeaderLeft>
        <HeaderTitle>Recordatorios</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC: {rfc}</Text>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
          </Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : reminders.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No tienes recordatorios pendientes.
          </Text>
        ) : (
          <View className="gap-3">
            {reminders.map((r) => (
              <View key={r.id} className="rounded-2xl border border-border bg-card p-4">
                <Text className="text-[15px] font-bold text-foreground">{LABEL[r.type]}</Text>
                <Text variant="muted" className="mt-1 text-sm">Corte: {r.corte}</Text>
                <Text variant="muted" className="mt-1 text-sm">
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
