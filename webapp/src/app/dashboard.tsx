import { useEffect, useState } from 'react';
import { ScrollView, View, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

interface EfirmaItem {
  rfc: string;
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
 * Dashboard (home) — hub posterior al onboarding. Top bar con el selector de
 * taxpayer (esquina superior derecha) y cards en grid de 2 columnas.
 */
const ACCIONES = [
  { ruta: '/emitir', titulo: 'Facturar', descripcion: 'Emite una factura (CFDI) en un clic.' },
  { ruta: '/gastos', titulo: 'Pedir factura', descripcion: 'Registra gastos y sigue el estado de cada proveedor.' },
  { ruta: '/clients', titulo: 'Clientes', descripcion: 'Tu catálogo de receptores.' },
  { ruta: '/deducciones', titulo: 'Deducciones', descripcion: 'Tu proyección anual de deducciones (Art. 151).' },
  { ruta: '/reminders', titulo: 'Recordatorios', descripcion: 'Cortes y cierres del ejercicio pendientes.' },
] as const;

export default function DashboardScreen() {
  const router = useRouter();
  const { rfc } = useLocalSearchParams<{ rfc?: string }>();

  const [activeRfc, setActiveRfc] = useState<string>(readStoredRfc() ?? rfc ?? '');
  const [efirmas, setEfirmas] = useState<EfirmaItem[]>([]);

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
    label: e.hasPassword ? e.rfc : `${e.rfc} · sin contraseña`,
  }));

  return (
    <ScrollView className="flex-1 bg-background">
      {/* Top bar: logo + selector de taxpayer (esquina superior derecha) */}
      <View className="border-b border-border bg-card">
        <View className="mx-auto w-full max-w-5xl flex-row items-center justify-between px-6 py-3">
          <View className="flex-row items-center gap-3">
            <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary">
              <Text className="text-base font-bold text-primary-foreground">F</Text>
            </View>
            <Text className="text-lg font-semibold text-foreground">Fintecia</Text>
          </View>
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
        </View>
      </View>

      {/* Acciones en grid de 2 columnas (cards cuadradas) */}
      <View className="mx-auto w-full max-w-5xl px-6 py-8">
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
