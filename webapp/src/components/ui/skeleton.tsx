import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { useReducedMotion } from "./animate";
import { cn } from "@/lib/utils";

/**
 * Skeleton — placeholder con shimmer (pulso de opacidad) para estados de carga.
 *
 * Comunica "hay datos por acá, están cargando" en vez de mostrar un layout
 * vacío o un spinner. Respeta `prefers-reduced-motion` (sin animación si el
 * usuario la desactiva). Uso: `<Skeleton className="h-24 w-full rounded-2xl" />`
 * (mismo patrón de className que el resto de componentes UI).
 */
export function Skeleton({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const opacity = useSharedValue(0.5);

  useEffect(() => {
    if (reduce) {
      opacity.value = 0.6;
      return;
    }
    opacity.value = withRepeat(
      withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      className={cn("rounded-2xl bg-muted", className)}
      style={animatedStyle}
    />
  );
}

/** Skeleton de un renglón de texto (barra fina), p. ej. dentro de una card. */
export function SkeletonLine({ className }: { className?: string }) {
  return <View className={cn("h-3.5 rounded-md bg-muted", className)} />;
}
