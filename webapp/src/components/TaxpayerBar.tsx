import { View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { PeriodSelector } from '@/components/PeriodSelector';
import { Text } from '@/components/ui/text';
import { useNotifications } from '@/lib/notifications';
import { useTaxpayer } from '@/lib/taxpayer-context';

/**
 * Top bar global (vive en el Shell): selector de taxpayer + campanita de
 * notificaciones, visible en TODAS las pantallas del grupo (app). El RFC
 * activo sale del `TaxpayerProvider` (Context reactivo, no localStorage).
 * `relative z-10` lo eleva sobre el contenido para que el dropdown (popup) del
 * selector no quede cubierto.
 */
export function TaxpayerBar() {
  const router = useRouter();
  const { setActiveRfc, taxpayers, effectiveRfc } = useTaxpayer();
  const { data: notifications } = useNotifications();

  const rfcOptions = taxpayers.map((t) => ({
    value: t.rfc ?? '',
    label: t.razonSocial ? `${t.razonSocial} · ${t.rfc}` : (t.rfc ?? ''),
  }));

  const addTaxpayerFooter = (
    <Pressable
      onPress={() => router.push({ pathname: '/onboard', params: { nuevo: '1' } })}
      className="flex-row items-center gap-2 px-4 py-3"
      accessibilityRole="button"
      accessibilityLabel="Agregar contribuyente"
    >
      <Text className="text-base font-semibold text-primary">＋</Text>
      <Text className="text-sm font-semibold text-foreground">Agregar contribuyente</Text>
    </Pressable>
  );

  const expiringCount =
    notifications?.credenciales.filter((c) => c.expired || c.expiringSoon).length ?? 0;

  return (
    <View className="relative z-10 border-b border-border bg-card">
      <View className="mx-auto w-full max-w-5xl flex-row items-center justify-end px-6 py-3">
        <View className="flex-row items-center gap-3">
          {taxpayers.length > 0 ? (
            <View className="w-64">
              <Combobox
                options={rfcOptions}
                value={effectiveRfc}
                onValueChange={setActiveRfc}
                placeholder="Selecciona el RFC"
                searchPlaceholder="Buscar RFC..."
                triggerClassName="min-h-10"
                mode="popup"
                footer={addTaxpayerFooter}
              />
            </View>
          ) : (
            <Pressable
              onPress={() => router.push({ pathname: '/onboard', params: { nuevo: '1' } })}
              className="min-h-10 flex-row items-center gap-2 rounded-md border border-border bg-background px-3"
              accessibilityRole="button"
              accessibilityLabel="Agregar contribuyente"
            >
              <Text className="text-base font-semibold text-primary">＋</Text>
              <Text className="text-sm font-semibold text-foreground">Agregar contribuyente</Text>
            </Pressable>
          )}
          {/* Selector global de periodo fiscal (issue #263): mes/trimestre/año. */}
          <View className="w-44">
            <PeriodSelector />
          </View>
          <Pressable
            onPress={() => router.push('/notificaciones')}
            accessibilityRole="button"
            accessibilityLabel="Notificaciones"
            className="relative min-h-10 min-w-10 items-center justify-center rounded-md border border-border bg-background px-2"
          >
            <Text className="text-base">🔔</Text>
            {expiringCount > 0 ? (
              <View className="absolute -right-1 -top-1 h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1">
                <Text className="text-[10px] font-bold text-destructive-foreground">{expiringCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>
    </View>
  );
}
