import { Pressable } from "react-native";
import { Text } from "@/components/ui/text";

export interface ShowMoreButtonProps {
  hasMore: boolean;
  /** Total de items restantes (solo se conoce en modo `client`). */
  remaining?: number;
  onLoadMore: () => void;
}

/**
 * Botón "Mostrar más" compartido. En modo `client` se conoce el total restante;
 * en `server` solo `hasMore` (el backend no expone el total), así que se muestra
 * sin el contador.
 */
export function ShowMoreButton({ hasMore, remaining, onLoadMore }: ShowMoreButtonProps) {
  if (!hasMore) return null;
  return (
    <Pressable
      onPress={onLoadMore}
      className="rounded-lg border border-border bg-card py-3"
      accessibilityRole="button"
    >
      <Text className="text-center text-sm font-semibold text-foreground">
        {remaining != null ? `Mostrar más (${remaining} restantes)` : "Mostrar más"}
      </Text>
    </Pressable>
  );
}
