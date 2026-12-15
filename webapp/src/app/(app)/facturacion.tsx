import { ScrollView, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Header, HeaderTitle } from '@/components/ui/header';
import { useTaxpayer } from '@/lib/taxpayer-context';

/**
 * Hub del dominio Facturación (emisor + receptor + fiscal). Agrupa las acciones
 * que antes estaban sueltas en el rail lateral, para que el rail quede con solo
 * lo global (Inicio · Facturación · Configuración).
 */
const ACCIONES = [
  { ruta: '/emitir', titulo: 'Facturar', descripcion: 'Emite una factura (CFDI) en un clic.' },
  { ruta: '/gastos', titulo: 'Pedir factura', descripcion: 'Registra gastos y sigue el estado de cada proveedor.' },
  { ruta: '/clients', titulo: 'Clientes', descripcion: 'Tu catálogo de receptores.' },
  { ruta: '/facturas', titulo: 'Facturas', descripcion: 'Tus CFDI descargados del SAT (local).' },
  { ruta: '/deducciones', titulo: 'Deducciones', descripcion: 'Tu proyección anual de deducciones (Art. 151).' },
  { ruta: '/reminders', titulo: 'Recordatorios', descripcion: 'Cortes y cierres del ejercicio pendientes.' },
] as const;

export default function FacturacionScreen() {
  const router = useRouter();
  const { effectiveRfc: rfc } = useTaxpayer();

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderTitle>Facturación</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-5xl px-6 py-6">
        <View className="-mx-1.5 flex-row flex-wrap">
          {ACCIONES.map((a) => (
            <View key={a.ruta} className="w-1/2 p-1.5">
              <Pressable
                onPress={() => router.push({ pathname: a.ruta, params: { rfc } })}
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
