import { useEffect, useState } from 'react';
import { ScrollView, View, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useFinancials } from '@/lib/financials';
import { useNotifications } from '@/lib/notifications';
import { formatMxn, moneyAmount } from '@/lib/money';

interface EfirmaItem {
  rfc: string;
  razonSocial: string | null;
  validTo: string | null;
  hasPassword: boolean;
}

const STORAGE_KEY = 'fintecia:activeTaxpayerRfc';

function readStoredRfc(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

function writeStoredRfc(rfc: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, rfc);
  } catch {
    // almacenamiento no disponible
  }
}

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
  const [efirmas, setEfirmas] = useState<EfirmaItem[]>([]);
  const { data: financials, loading: finLoading } = useFinancials(activeRfc);
  const { data: notifications } = useNotifications();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/efirmas');
        const body = (await res.json()) as { efirmas?: EfirmaItem[] };
        const list = body.efirmas ?? [];
        if (cancelled) return;
        setEfirmas(list);
        setActiveRfc((current) => {
          if (current && list.some((e) => e.rfc === current)) return current;
          return list[0]?.rfc ?? '';
        });
      } catch {
        // selector vacío: se muestra solo el RFC activo
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeRfc) writeStoredRfc(activeRfc);
  }, [activeRfc]);

  const rfcOptions = efirmas.map((e) => ({
    value: e.rfc,
    label: e.razonSocial ? `${e.razonSocial} · ${e.rfc}` : e.hasPassword ? e.rfc : `${e.rfc} · sin contraseña`,
  }));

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
      {/* Top bar: logo + selector de taxpayer + campanita */}
      <View className="border-b border-border bg-card">
        <View className="mx-auto w-full max-w-5xl flex-row items-center justify-between px-6 py-3">
          <View className="flex-row items-center gap-3">
            <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary">
              <Text className="text-base font-bold text-primary-foreground">F</Text>
            </View>
            <Text className="text-lg font-semibold text-foreground">Fintecia</Text>
          </View>
          <View className="flex-row items-center gap-3">
            <View className="w-64">
              <Combobox
                options={rfcOptions}
                value={activeRfc}
                onValueChange={setActiveRfc}
                placeholder="Selecciona el RFC"
                searchPlaceholder="Buscar RFC..."
                triggerClassName="min-h-10"
              />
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
                onPress={() => router.push({ pathname: a.ruta, params: { rfc: activeRfc } })}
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
