import { View, Pressable } from "react-native";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";

export interface ListChip<F> {
  value: F;
  label: string;
}

export interface ListToolbarProps<F> {
  query: string;
  onQueryChange: (q: string) => void;
  searchPlaceholder?: string;
  chips: ListChip<F>[];
  filter: F;
  onFilterChange: (f: F) => void;
}

/**
 * Toolbar compartida de listados: buscador + chips de filtro. La lógica de
 * filtrado/paginación vive en `useListQuery`; acá solo va el input y los chips.
 */
export function ListToolbar<F>({
  query,
  onQueryChange,
  searchPlaceholder,
  chips,
  filter,
  onFilterChange,
}: ListToolbarProps<F>) {
  return (
    <View>
      <Input
        value={query}
        onChangeText={onQueryChange}
        placeholder={searchPlaceholder ?? "Buscar..."}
        autoCorrect={false}
        className="mb-3"
      />
      {chips.length > 0 ? (
        <View className="mb-4 flex-row flex-wrap gap-2">
          {chips.map((c) => {
            const active = filter === c.value;
            return (
              <Pressable
                key={String(c.value)}
                onPress={() => onFilterChange(c.value)}
                className={`rounded-full border px-4 py-2 ${
                  active ? "border-primary bg-accent" : "border-border bg-card"
                }`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text
                  className={`text-sm font-semibold ${active ? "text-primary" : "text-foreground"}`}
                >
                  {c.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
