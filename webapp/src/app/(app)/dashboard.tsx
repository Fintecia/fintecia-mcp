import { useEffect, useState } from 'react';
import { ScrollView, View, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useFinancials } from '@/lib/financials';
import { useNotifications } from '@/lib/notifications';
import { useProfileList } from '@/lib/profile';
import { formatMxn, moneyAmount } from '@/lib/money';
import { readStoredRfc, writeStoredRfc } from '@/lib/active-rfc';

/**
 * Dashboard (home) — hub posterior al onboarding. Top bar con selector de
 * taxpayer + campanita de notificaciones. Sección de métricas financieras
 * (Tu dinero / Lo que ganaste / por cobrar / por pagar) leídas del backend vía
 * el MCP, y grid de acciones (Facturar, Pedir factura, Clientes, Deducciones,
 * Recordatorios, Facturas).
 */
const ACCIONES = [
  { ruta: '/emitir', titulo: 'Facturar', descripcion: 'Emite una factura (CFDI) en un clic.' },
  { ruta: '/gastos', titulo: 'Pedir factura', descripcion: 'Registra gastos y sigue el estado de cada proveedor.' },
  { ruta: '/clients', titulo: 'Clientes', descripcion: 'Tu catálogo de receptores.' },
  { ruta: '/deducciones', titulo: 'Deducciones', descripcion: 'Tu proyección anual de deducciones (Art. 151).' },
  { ruta: '/facturas', titulo: 'Facturas', descripcion: 'Tus CFDI descargados del SAT (local).' },
  { ruta: '/reminders', titulo: 'Recordatorios', descripcion: 'Cortes y cierres del ejercicio pendientes.' },
] as const;

export default function DashboardScreen() {
  const router = useRouter();
  const { rfc } = useLocalSearchParams<{ rfc?: string }>();

  const [activeRfc, setActiveRfc] = useState<string>(readStoredRfc() ?? rfc ?? '');
  // Taxpayers VINCULADOS del backend (no e-firmas locales): gastos, clientes,
  // deducciones y financieros son recursos del backend keyed por taxpayer. Una
  // e-firma local sin vincular no es un taxpayer consultable.
  const { taxpayers } = useProfileList();
  // RFC efectivo: el seleccionado si sigue vigente; si no, el primer taxpayer.
  const effectiveRfc = activeRfc && taxpayers.some((t) => t.rfc === activeRfc) ? activeRfc : taxpayers[0]?.rfc ?? '';
  const { data: financials, loading: finLoading } = useFinancials(effectiveRfc);
  const { data: notifications } = useNotifications();

  useEffect(() => {
    if (effectiveRfc) writeStoredRfc(effectiveRfc);
  }, [effectiveRfc]);

  const rfcOptions = taxpayers.map((t) => ({
    value: t.rfc ?? '',
    label: t.razonSocial ? `${t.razonSocial} · ${t.rfc}` : (t.rfc ?? ''),
  }));

  // Footer del selector: "Agregar contribuyente" (mismo patrón que el
  // TaxpayerSwitcher de Flutter, que cerraba el dropdown con un ítem "Crear").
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

  const balances = financials?.balances;
  const assets = moneyAmount(balances?.assets);
  const liabilities = moneyAmount(balances?.liabilities);
  const tuDinero = assets - liabilities;

  const periodNet = financials?.periodNet;
  const loQueGanaste = moneyAmount(periodNet?.result);

  const rp = financials?.receivablesPayables;
  const porCobrar = moneyAmount(rp?.accountsReceivable);
  const porPagar = moneyAmount(rp?.suppliers) + moneyAmount(rp?.diverseCreditors);

  const expiringCount =
    notifications?.credenciales.filter((c) => c.expired || c.expiringSoon).length ?? 0;

  return (
    <ScrollView className="flex-1 bg-background">
      {/* Top bar: selector de taxpayer + campanita (el logo Fintecia vive en el
          rail lateral; no se duplica acá). */}
      <View className="border-b border-border bg-card">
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
              // Sin taxpayers: botón + directo al alta (como Flutter
              // TaxpayerSwitcher con `taxpayers.isEmpty`).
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
            {/* "+" siempre visible (no solo en el dropdown): alta de otro
                contribuyente, sin abrir el selector. */}
            {taxpayers.length > 0 ? (
              <Pressable
                onPress={() => router.push({ pathname: '/onboard', params: { nuevo: '1' } })}
                accessibilityRole="button"
                accessibilityLabel="Agregar contribuyente"
                className="min-h-10 min-w-10 items-center justify-center rounded-md border border-border bg-background px-2"
              >
                <Text className="text-base font-semibold text-primary">＋</Text>
              </Pressable>
            ) : null}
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

      <View className="mx-auto w-full max-w-5xl px-6 py-8">
        {/* Métricas financieras (S5) */}
        <View className="mb-8 gap-3">
          <Text className="text-sm font-bold text-foreground">Tu panorama</Text>
          {finLoading ? (
            <View className="flex-row flex-wrap gap-3">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} className="h-24 w-1/2 max-w-[calc(50%-6px)] flex-1 rounded-2xl border border-border bg-card" />
              ))}
            </View>
          ) : (
            <View className="-mx-1.5 flex-row flex-wrap">
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Tu dinero (recursos − deudas)</CardDescription>
                    <CardTitle className={tuDinero >= 0 ? 'text-primary' : 'text-destructive'}>
                      {formatMxn(tuDinero)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Lo que ganaste (período)</CardDescription>
                    <CardTitle className={loQueGanaste >= 0 ? 'text-primary' : 'text-destructive'}>
                      {formatMxn(loQueGanaste)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Por cobrar</CardDescription>
                    <CardTitle className="text-foreground">{formatMxn(porCobrar)}</CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Por pagar</CardDescription>
                    <CardTitle className="text-destructive">{formatMxn(porPagar)}</CardTitle>
                  </CardHeader>
                </Card>
              </View>
            </View>
          )}
        </View>

        {/* Acciones en grid de 2 columnas (cards cuadradas) */}
        <View className="-mx-1.5 flex-row flex-wrap">
          {ACCIONES.map((a) => (
            <View key={a.ruta} className="w-1/2 p-1.5">
              <Pressable
                onPress={() => router.push({ pathname: a.ruta, params: { rfc: effectiveRfc } })}
                className="h-full"
                accessibilityRole="button"
              >
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardTitle className="text-base">{a.titulo}</CardTitle>
                    <CardDescription className="leading-snug">{a.descripcion}</CardDescription>
                  </CardHeader>
                </Card>
              </Pressable>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
