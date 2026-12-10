import { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

/**
 * Deducciones anuales (FEP #204, S7 premium) — resumen del cálculo anual sobre
 * data real: tope Art. 151, saldo a favor ("te ahorrarías") y optimización
 * ("estás dejando de deducir"). Lee del backend `POST /api/deducciones-anual`
 * (same-origin, el MCP reenvía al backend con el ID token).
 */
interface Resumen {
  ok: boolean;
  regimen: string;
  ingresosAnuales: number;
  topeArt151: number;
  deduccionesAplicadas: number;
  saldoAFavor: number;
  tasaMarginal: number;
  espacioRestante: number;
  optimizacionPotencial: number;
  disclaimer: string;
}

const RFC_RE = /^[A-ZÑ&0-9]{12,13}$/;

function money(n: number): string {
  return `$${n.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function DeduccionesScreen() {
  const { rfc: rfcParam } = useLocalSearchParams<{ rfc?: string }>();
  const [rfc, setRfc] = useState(rfcParam ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);

  const consultar = async () => {
    const rfcNorm = rfc.trim().toUpperCase();
    if (!RFC_RE.test(rfcNorm)) {
      setError('RFC inválido.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/deducciones-anual', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfcNorm }),
      });
      const data = (await res.json()) as Resumen & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? 'no se pudo consultar');
      }
      setResumen(data);
    } catch (e) {
      setError(`No se pudo consultar: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-[#F6F8FC]"
      contentContainerStyle={{ padding: 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="mx-auto w-full max-w-[440px] rounded-2xl border border-[#E5E7EB] bg-white p-8 shadow-lg">
        <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">
          Deducciones anuales
        </Text>
        <Text className="mt-1.5 mb-4 text-sm leading-relaxed text-[#6B7280]">
          Tu proyección de deducciones personales (Art. 151) con tus datos reales.
        </Text>

        <View className="gap-3">
          <View>
            <Text className="mb-1.5 text-sm font-semibold text-[#1F2937]">RFC</Text>
            <TextInput
              value={rfc}
              onChangeText={(t) => setRfc(t.toUpperCase())}
              placeholder="Ej. AAA010101AAA"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={13}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
            />
          </View>

          <Pressable
            onPress={consultar}
            disabled={loading}
            className={`items-center rounded-[10px] py-3 active:bg-[#0842A0] ${
              loading ? 'bg-[#A8C3E8]' : 'bg-[#0B57D0]'
            }`}
          >
            <Text className="text-[15px] font-semibold text-white">
              {loading ? 'Consultando…' : 'Consultar'}
            </Text>
          </Pressable>

          {error ? (
            <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
          ) : null}
        </View>

        {resumen ? (
          <View className="mt-6 gap-3">
            <View className="gap-2 rounded-xl border border-[#E5E7EB] bg-[#F6F8FC] p-4">
              <Text className="text-sm font-semibold text-[#1F2937]">
                Te ahorrarías:{' '}
                <Text className="text-[#1B873B]">{money(resumen.saldoAFavor)}</Text>
              </Text>
              <Text className="text-sm text-[#1F2937]">
                Estás dejando de deducir:{' '}
                <Text className="text-[#B3261E]">{money(resumen.optimizacionPotencial)}</Text>
              </Text>
              <Text className="text-sm text-[#1F2937]">
                Tope Art. 151: {money(resumen.topeArt151)}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                Deducciones aplicadas: {money(resumen.deduccionesAplicadas)}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                Espacio restante: {money(resumen.espacioRestante)}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                Tasa marginal: {(resumen.tasaMarginal * 100).toFixed(2)}%
              </Text>
            </View>
            <Text className="text-xs leading-relaxed text-[#6B7280]">{resumen.disclaimer}</Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
