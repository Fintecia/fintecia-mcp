import type { ReactNode } from "react";
import { useRouter } from "expo-router";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { useProfileList } from "@/lib/profile";

/**
 * Gate para los main panes (grupo `(app)`): si no hay ningún taxpayer vinculado
 * al backend, muestra el CTA "Agregar contribuyente" (mismo patrón que el
 * `TaxpayerSwitcher` de Flutter con `taxpayers.isEmpty`) en lugar del contenido.
 *
 * Evita la UX confusa de "RFC activo sin taxpayer vinculado": si la lista está
 * vacía (no hay doc en Firestore para este uid), el usuario ve el alta directa
 * en todas las pantallas, no un error por pantalla.
 */
export function TaxpayerGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { taxpayers, loading } = useProfileList();

  if (loading) {
    return <Spinner className="flex-1 py-24" />;
  }

  if (taxpayers.length === 0) {
    return (
      <EmptyState
        className="flex-1"
        title="No tienes un contribuyente vinculado"
        description="Vincula tu e-firma para facturar, pedir facturas y gestionar tus clientes."
        action={{
          label: "Agregar contribuyente",
          onPress: () => router.push({ pathname: "/onboard", params: { nuevo: "1" } }),
        }}
      />
    );
  }

  return <>{children}</>;
}
