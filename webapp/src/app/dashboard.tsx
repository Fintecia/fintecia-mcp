import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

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
  const [efirmasLoading, setEfirmasLoading] = useState(true);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [query, setQuery] = useState('');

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
      } finally {
        if (!cancelled) setEfirmasLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeRfc) writeStoredRfc(activeRfc);
  }, [activeRfc]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return efirmas;
    return efirmas.filter((e) => e.rfc.includes(q));
  }, [efirmas, query]);

  const selectRfc = (next: string) => {
    setActiveRfc(next);
    setSelectorOpen(false);
    setQuery('');
  };

  return (
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <View className="mb-3 h-10 w-10 items-center justify-center rounded-[10px] bg-[#0B57D0]">
          <Text className="text-lg font-extrabold text-white">F</Text>
        </View>
        <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">Fintecia</Text>

        {/* Selector de taxpayer (e-firmas locales) */}
        <Pressable
          onPress={() => setSelectorOpen((s) => !s)}
          className="mt-3 flex-row items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5"
        >
          <Text className="text-sm font-semibold text-[#1F2937]">
            RFC: {activeRfc || '—'}
          </Text>
          <Text className="text-sm text-[#6B7280]">{selectorOpen ? '▲' : '▼'}</Text>
        </Pressable>

        {selectorOpen ? (
          <View className="mt-2 gap-2 rounded-lg border border-[#E5E7EB] bg-white p-3">
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Buscar por RFC"
              autoCapitalize="characters"
              autoCorrect={false}
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#1F2937]"
            />
            {efirmasLoading ? (
              <ActivityIndicator size="small" color="#0B57D0" />
            ) : filtered.length === 0 ? (
              <Text className="text-sm text-[#6B7280]">Sin e-firmas que coincidan.</Text>
            ) : (
              filtered.map((e) => (
                <Pressable
                  key={e.rfc}
                  onPress={() => selectRfc(e.rfc)}
                  className="rounded-lg px-3 py-2 active:bg-[#F3F6FC]"
                >
                  <Text
                    className={`text-sm ${e.rfc === activeRfc ? 'font-bold text-[#0B57D0]' : 'text-[#1F2937]'}`}
                  >
                    {e.rfc}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        ) : null}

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
