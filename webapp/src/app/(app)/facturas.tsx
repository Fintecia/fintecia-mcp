import { useMemo, useState } from 'react';
import { ScrollView, View, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { resolveActiveRfc } from '@/lib/active-rfc';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useCfdiList, type CfdiEntry } from '@/lib/cfdi';
import { formatMxn } from '@/lib/money';

/**
 * Facturas (S6) — listado de CFDI descargados del SAT, leído 100% de la
 * máquina (índice local, sin backend). Buscador + chips de dirección +
 * paginación client-side (el índice es chico y ya está en memoria).
 * Equivalente a `cfdi_list_screen.dart`.
 */

type Direction = 'todas' | 'recibidas' | 'emitidas';

const PAGE_SIZE = 25;

export default function FacturasScreen() {
  const { rfc: rfcParam } = useLocalSearchParams<{ rfc?: string }>();
  const rfc = resolveActiveRfc(rfcParam);
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<Direction>('todas');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const { cfdis, loading, error } = useCfdiList(query, rfc);

  // Filtro de dirección client-side (el índice ya está acotado por RFC).
  const filtered = useMemo(() => {
    const dir = direction;
    if (dir === 'todas') return cfdis;
    return cfdis.filter((c) => (dir === 'emitidas' ? c.tipo === 'emitidos' : c.tipo !== 'emitidos'));
  }, [cfdis, direction]);

  const shown = filtered.slice(0, visible);
  const hasMore = filtered.length > shown.length;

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

        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar por emisor, receptor, serie, folio o UUID"
          autoCorrect={false}
          className="mb-3"
        />

        {/* Chips de dirección */}
        <View className="mb-4 flex-row gap-2">
          {(['todas', 'recibidas', 'emitidas'] as const).map((d) => (
            <Pressable
              key={d}
              onPress={() => {
                setDirection(d);
                setVisible(PAGE_SIZE);
              }}
              className={`rounded-full border px-4 py-2 ${direction === d ? 'border-primary bg-accent' : 'border-border bg-card'}`}
              accessibilityRole="button"
              accessibilityState={{ selected: direction === d }}
            >
              <Text className={`text-sm font-semibold ${direction === d ? 'text-primary' : 'text-foreground'}`}>
                {d === 'todas' ? 'Todas' : d === 'recibidas' ? 'Recibidas' : 'Emitidas'}
              </Text>
            </Pressable>
          ))}
        </View>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : filtered.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {query ? 'Sin resultados para tu búsqueda.' : 'Todavía no hay CFDI descargados para este RFC.'}
          </Text>
        ) : (
          <View className="gap-3">
            {shown.map((c) => (
              <FacturaRow key={c.uuid} c={c} onPress={() => router.push({ pathname: '/factura', params: { uuid: c.uuid } })} />
            ))}
            {hasMore ? (
              <Pressable
                onPress={() => setVisible((v) => v + PAGE_SIZE)}
                className="rounded-lg border border-border bg-card py-3"
                accessibilityRole="button"
              >
                <Text className="text-center text-sm font-semibold text-foreground">
                  Mostrar más ({filtered.length - shown.length} restantes)
                </Text>
              </Pressable>
            ) : null}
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
