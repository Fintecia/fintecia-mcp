import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';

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
  const router = useRouter();
  const { effectiveRfc } = useTaxpayer();
  const [rfc, setRfc] = useState(effectiveRfc);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);

  // Sincroniza el input de RFC cuando el selector cambia de contribuyente.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRfc(effectiveRfc);
  }, [effectiveRfc]);

  const consultar = async () => {
    const rfcNorm = rfc.trim().toUpperCase();
    if (!RFC_RE.test(rfcNorm)) {
      setError('RFC inválido.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/api/deducciones-anual', {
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
    <ScrollView className="flex-1 bg-background" keyboardShouldPersistTaps="handled">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Deducciones anuales</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <View className="mx-auto w-full max-w-[440px] rounded-2xl border border-border bg-card p-8">
        <Text variant="muted" className="mb-4 text-sm leading-relaxed">
          Tu proyección de deducciones personales (Art. 151) con tus datos reales.
        </Text>

        <View className="gap-3">
          <View>
            <Text className="mb-1.5 text-sm font-semibold text-foreground">RFC</Text>
            <Input
              value={rfc}
              onChangeText={(t) => setRfc(t.toUpperCase())}
              placeholder="Ej. AAA010101AAA"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={13}
            />
          </View>

          <Button onPress={consultar} loading={loading} textClassName="text-[15px] font-semibold">
            {loading ? 'Consultando…' : 'Consultar'}
          </Button>

          {error ? (
            <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
              {error}
            </Text>
          ) : null}
        </View>

        {resumen ? (
          <View className="mt-6 gap-3">
            <View className="gap-2 rounded-xl border border-border bg-muted/50 p-4">
              <Text className="text-sm font-semibold text-foreground">
                Te ahorrarías:{' '}
                <Text className="text-primary">{money(resumen.saldoAFavor)}</Text>
              </Text>
              <Text className="text-sm text-foreground">
                Estás dejando de deducir:{' '}
                <Text className="text-destructive">{money(resumen.optimizacionPotencial)}</Text>
              </Text>
              <Text className="text-sm text-foreground">
                Tope Art. 151: {money(resumen.topeArt151)}
              </Text>
              <Text className="text-sm text-foreground">
                Deducciones aplicadas: {money(resumen.deduccionesAplicadas)}
              </Text>
              <Text className="text-sm text-foreground">
                Espacio restante: {money(resumen.espacioRestante)}
              </Text>
              <Text className="text-sm text-foreground">
                Tasa marginal: {(resumen.tasaMarginal * 100).toFixed(2)}%
              </Text>
            </View>
            <Text variant="muted" className="text-xs leading-relaxed">{resumen.disclaimer}</Text>
          </View>
        ) : null}
        </View>
      </View>
    </ScrollView>
  );
}
