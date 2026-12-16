import { View, Pressable, Text as RNText } from "react-native";
import { Link, usePathname } from "expo-router";
import { Text } from "@/components/ui/text";
import { TaxpayerBar } from "@/components/TaxpayerBar";
import { cn } from "@/lib/utils";
import { useWindowSizeClass } from "@/lib/breakpoints";

/**
 * Shell de navegación (S3/S9) — rail lateral persistente con los links a las
 * rutas (equivalente al `MainScaffold` + `NavigationRail` de Flutter). En
 * viewports `expanded`+ (≥840dp) el rail queda fijo a la izquierda; en
 * compact/medium colapsa a una fila superior de atajos (la navegación completa
 * sigue viviendo en el grid del dashboard).
 */

export interface ShellLink {
  ruta: string;
  titulo: string;
}

const LINKS: ShellLink[] = [
  { ruta: "/dashboard", titulo: "Inicio" },
  { ruta: "/facturacion", titulo: "Facturación" },
  { ruta: "/configuracion", titulo: "Configuración" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const sizeClass = useWindowSizeClass();
  const showRail = sizeClass === "expanded" || sizeClass === "large" || sizeClass === "extraLarge";
  const pathname = usePathname();

  if (!showRail) {
    // compact/medium: sin rail lateral (la navegación vive en el dashboard).
    return (
      <View className="flex-1 bg-background">
        <TaxpayerBar />
        <View className="flex-1">{children}</View>
      </View>
    );
  }

  return (
    <View className="flex-1 flex-row bg-background">
      {/* Rail lateral */}
      <View className="w-56 shrink-0 border-r border-border bg-card">
        <View className="flex-row items-center gap-2 px-4 py-4">
          <View className="h-7 w-7 items-center justify-center rounded-md bg-primary">
            <Text className="text-sm font-bold text-primary-foreground">F</Text>
          </View>
          <Text className="text-base font-semibold text-foreground">Fintecia</Text>
        </View>
        <View className="gap-1 px-2">
          {LINKS.map((l) => {
            const active = pathname === l.ruta || (l.ruta !== "/dashboard" && pathname.startsWith(l.ruta));
            return (
              <Link key={l.ruta} href={l.ruta as never} asChild>
                <Pressable
                  className={cn("rounded-md px-3 py-2", active ? "bg-accent" : "")}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <RNText className={cn("text-sm", active ? "font-semibold text-primary" : "text-foreground")}>
                    {l.titulo}
                  </RNText>
                </Pressable>
              </Link>
            );
          })}
        </View>
      </View>

      {/* Contenido: top bar global (selector) + pantalla */}
      <View className="flex-1">
        <TaxpayerBar />
        <View className="flex-1">{children}</View>
      </View>
    </View>
  );
}
