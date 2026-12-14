import { Stack } from 'expo-router';
import { Shell } from '@/components/Shell';
import { TaxpayerGate } from '@/components/TaxpayerGate';

/**
 * Grupo de rutas "app" (dentro del shell): pantallas principales con el rail
 * lateral persistente en desktop. El detalle (factura), identidad, notificaciones,
 * premium, login y onboard viven FUERA del grupo (full-page con back), igual que
 * Flutter mantenía las sub-pantallas fuera del ShellRoute.
 *
 * El `TaxpayerGate` envuelve el Stack: si no hay taxpayer vinculado, todas las
 * pantallas del grupo muestran el CTA "Agregar contribuyente" (no errores por
 * pantalla).
 */
export default function AppLayout() {
  return (
    <Shell>
      <TaxpayerGate>
        <Stack screenOptions={{ headerShown: false }} />
      </TaxpayerGate>
    </Shell>
  );
}
