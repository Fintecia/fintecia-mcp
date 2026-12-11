import { useState } from 'react';
import { ScrollView, View, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useCfdiList } from '@/lib/cfdi';
import { formatMxn } from '@/lib/money';

/**
 * Facturas (S6) — listado de CFDI descargados del SAT, leído 100% de la
 * máquina (índice local, sin backend). Equivalente a `cfdi_list_screen.dart`.
 */
export default function FacturasScreen() {
  const { rfc } = useLocalSearchParams<{ rfc?: string }>();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const { cfdis, loading, error } = useCfdiList(query);

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))} />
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
          className="mb-4"
        />

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : cfdis.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {query ? 'Sin resultados para tu búsqueda.' : 'Todavía no hay CFDI descargados.'}
          </Text>
        ) : (
          <View className="gap-3">
            {cfdis.map((c) => (
              <Pressable
                key={c.uuid}
                onPress={() => router.push({ pathname: '/factura', params: { uuid: c.uuid } })}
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
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
