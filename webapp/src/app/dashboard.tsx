import { useEffect, useState } from 'react';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import SearchableSelect from '@/components/SearchableSelect';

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
 * RFC) y enlaza a cada feature con el RFC activo.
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

  const rfcOptions = efirmas.map((e) => ({ clave: e.rfc, descripcion: e.hasPassword ? '' : '⚠ falta contraseña' }));

  return (
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <View className="mb-3 h-10 w-10 items-center justify-center rounded-[10px] bg-[#0B57D0]">
          <Text className="text-lg font-extrabold text-white">F</Text>
        </View>
        <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">Fintecia</Text>

        {/* Selector de taxpayer (e-firmas locales) */}
        <View className="mt-3">
          <SearchableSelect
            options={rfcOptions}
            value={activeRfc}
            onChange={setActiveRfc}
            placeholder="Selecciona el RFC"
          />
        </View>

        <View className="mt-6 gap-3">
          {ACCIONES.map((a) => (
            <Pressable
              key={a.ruta}
              onPress={() => router.push({ pathname: a.ruta, params: { rfc: activeRfc } })}
              className="rounded-2xl border border-[#E5E7EB] bg-white p-5 active:bg-[#F3F6FC]"
            >
              <Text className="text-[15px] font-bold text-[#1F2937]">{a.titulo}</Text>
              <Text className="mt-1 text-sm leading-relaxed text-[#6B7280]">{a.descripcion}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
