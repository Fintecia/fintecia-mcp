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
 * Dashboard (home) — hub posterior al onboarding. Muestra un selector de
 * taxpayer (alimentado de las e-firmas locales de la máquina, búsqueda por
 * RFC) y enlaza a cada feature con el RFC activo. Cards en grid de 2 columnas.
 */
const ACCIONES = [
  {
    ruta: '/emitir',
    titulo: 'Facturar',
    descripcion: 'Emite una factura (CFDI) en un clic.',
  },
  {
    ruta: '/gastos',
    titulo: 'Pedir factura',
    descripcion: 'Registra gastos y sigue el estado de cada proveedor.',
  },
  {
    ruta: '/clientes',
    titulo: 'Clientes',
    descripcion: 'Tu catálogo de receptores.',
  },
  {
    ruta: '/deducciones',
    titulo: 'Deducciones',
    descripcion: 'Tu proyección anual de deducciones (Art. 151).',
  },
  {
    ruta: '/reminders',
    titulo: 'Recordatorios',
    descripcion: 'Cortes y cierres del ejercicio pendientes.',
  },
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
        // Si el RFC activo ya no existe entre las e-firmas, cae al primero (default).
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
      <View className="mx-auto w-full max-w-5xl px-6 py-8">
        <View className="mb-3 h-10 w-10 items-center justify-center rounded-xl bg-primary">
          <Text className="text-lg font-bold text-primary-foreground">F</Text>
        </View>
        <Text variant="h3">Fintecia</Text>

        {/* Selector de taxpayer (e-firmas locales) */}
        <View className="mt-4">
          <Combobox
            options={rfcOptions}
            value={activeRfc}
            onValueChange={setActiveRfc}
            placeholder="Selecciona el RFC"
            searchPlaceholder="Buscar RFC..."
          />
        </View>

        {/* Acciones en grid de 2 columnas (cards cuadradas) */}
        <View className="-mx-1.5 mt-6 flex-row flex-wrap">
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
