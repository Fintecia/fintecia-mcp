import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';

/**
 * Deducciones anuales (FEP #204, S7 premium) — barra de progreso del tope Art.
 * 151 contra los datos reales: cuánto llevo deducido y cuánto me falta. El RFC
 * sale del selector (sin input). Lee del backend `POST /api/deducciones-anual`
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
  /** Conteo de facturas deducibles del año (PUE + PPD con complemento). */
  cantidadFacturas?: number;
  disclaimer: string;
}

function money(n: number): string {
  return `$${n.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function DeduccionesScreen() {
  const router = useRouter();
  const { effectiveRfc: rfc } = useTaxpayer();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);

  // Auto-consulta al montar y cuando cambia el contribuyente del selector.
  useEffect(() => {
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- reseteo síncrono al cambiar de taxpayer */
    if (!rfc) {
      setLoading(false);
      setResumen(null);
      return;
    }
    setLoading(true);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    (async () => {
      try {
        const res = await fetchApi('/api/deducciones-anual', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc }),
        });
        const data = (await res.json()) as Resumen & { error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error ?? 'no se pudo consultar');
        if (!cancelled) setResumen(data);
      } catch (e) {
        if (!cancelled) setError(`No se pudo consultar: ${String(e)}`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc]);

  const pct =
    resumen && resumen.topeArt151 > 0
      ? Math.min(100, Math.round((resumen.deduccionesAplicadas / resumen.topeArt151) * 100))
      : 0;

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Deducciones anuales</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <View className="mx-auto w-full max-w-[440px] rounded-2xl border border-border bg-card p-8">
          <Text variant="muted" className="mb-4 text-sm leading-relaxed">
            Tu tope de deducciones personales (Art. 151) con tus datos reales.
          </Text>

          {loading ? (
            <ActivityIndicator size="large" color="#0B57D0" className="my-8" />
          ) : error ? (
            <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
              {error}
            </Text>
          ) : resumen ? (
            <View className="gap-4">
              {/* Barra de progreso: deducido vs. tope */}
              <View className="gap-2">
                <View className="flex-row items-end justify-between">
                  <Text className="text-sm font-semibold text-foreground">Deducciones</Text>
                  <Text className="text-xs text-muted-foreground">
                    {resumen.cantidadFacturas !== undefined
                      ? `${resumen.cantidadFacturas} factura${resumen.cantidadFacturas === 1 ? '' : 's'} · `
                      : ''}
                    {money(resumen.deduccionesAplicadas)} de {money(resumen.topeArt151)}
                  </Text>
                </View>
                <View className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <View
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${pct}%` }}
                  />
                </View>
                <View className="flex-row justify-between">
                  <Text className="text-xs text-muted-foreground">{pct}% del tope</Text>
                  <Text className="text-xs text-muted-foreground">
                    Te falta {money(resumen.espacioRestante)}
                  </Text>
                </View>
              </View>

              <View className="h-px bg-border" />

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
