import { Stack } from 'expo-router';
import { Shell } from '@/components/Shell';

/**
 * Grupo de rutas "app" (dentro del shell): pantallas principales con el rail
 * lateral persistente en desktop. El detalle (factura), identidad, notificaciones,
 * premium, login y onboard viven FUERA del grupo (full-page con back), igual que
 * Flutter mantenía las sub-pantallas fuera del ShellRoute.
 */
export default function AppLayout() {
  return (
    <Shell>
      <Stack screenOptions={{ headerShown: false }} />
    </Shell>
  );
}
