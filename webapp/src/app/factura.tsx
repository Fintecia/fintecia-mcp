import { useState } from 'react';
import { ScrollView, View, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { useCfdiDetail } from '@/lib/cfdi';
import { formatMxn } from '@/lib/money';

/**
 * Factura (S6) — detalle de un CFDI local: metadata + XML crudo (opcional).
 * Equivalente a `cfdi_detail_screen.dart`. Sin backend.
 */
export default function FacturaScreen() {
  const { uuid } = useLocalSearchParams<{ uuid?: string }>();
  const router = useRouter();
  const { entry, xml, loading, error } = useCfdiDetail(uuid);
  const [showXml, setShowXml] = useState(false);

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/facturas'))} />
        </HeaderLeft>
        <HeaderTitle>Detalle de factura</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : error ? (
          <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : entry ? (
          <View className="gap-3">
            <View className="rounded-2xl border border-border bg-card p-5">
              <Text className="text-base font-bold text-foreground">{entry.emisorNombre ?? entry.emisorRfc}</Text>
              <Text variant="muted" className="mt-1 text-sm">
                {entry.tipo === 'emitidos' ? 'Emitida' : 'Recibida'} · {entry.fecha?.slice(0, 10) ?? '—'}
              </Text>
            </View>

            <View className="rounded-2xl border border-border bg-card p-5">
              <Text className="mb-3 text-sm font-bold text-foreground">Datos</Text>
              <Row label="Emisor" value={`${entry.emisorNombre ?? '—'} (${entry.emisorRfc})`} />
              <Row label="Receptor" value={`${entry.receptorNombre ?? '—'} (${entry.receptorRfc})`} />
              {entry.serie || entry.folio ? (
                <Row label="Serie / folio" value={`${entry.serie ?? ''}${entry.serie && entry.folio ? '-' : ''}${entry.folio ?? ''}`} />
              ) : null}
              <Row label="UUID" value={entry.uuid} mono />
              <Row label="Total" value={formatMxn(entry.total)} />
            </View>

            <Pressable
              onPress={() => setShowXml((s) => !s)}
              className="rounded-2xl border border-border bg-card p-5"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-foreground">
                {showXml ? 'Ocultar XML' : 'Ver XML crudo'}
              </Text>
            </Pressable>

            {showXml ? (
              <View className="rounded-2xl border border-border bg-muted/40 p-5">
                <Text className="font-mono text-xs leading-relaxed text-foreground">{xml}</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No se encontró la factura.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <View className="mb-2.5 flex-row justify-between gap-3">
      <Text variant="muted" className="text-sm">{label}</Text>
      <Text className={`flex-1 text-right text-sm text-foreground ${mono ? 'font-mono' : ''}`}>{value}</Text>
    </View>
  );
}
