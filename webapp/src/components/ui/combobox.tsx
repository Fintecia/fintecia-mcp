import React, { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { View, TextInput, Pressable, Text, ScrollView } from "react-native";
import { cn } from "@/lib/utils";
import { useThemeColors } from "./theme-provider";
import { X, ChevronDown, ChevronUp } from "lucide-react-native";

export interface ComboboxOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface ComboboxGroup {
  label: string;
  options: ComboboxOption[];
}

export interface ComboboxProps extends React.ComponentPropsWithoutRef<typeof View> {
  className?: string;
  options: ComboboxOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  multiple?: boolean;
  selectedValues?: string[];
  onSelectedValuesChange?: (values: string[]) => void;
  groups?: ComboboxGroup[];
  renderItem?: (option: ComboboxOption, selected: boolean) => React.ReactNode;
  invalid?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  autoHighlight?: boolean;
  mode?: "select" | "popup";
  triggerClassName?: string;
  /**
   * Acción fija al final del dropdown (p.ej. "Agregar contribuyente" del
   * selector de taxpayer). Se renderiza debajo de la lista, siempre visible.
   */
  footer?: React.ReactNode;
}

/** Inline chip para multi-select. */
function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center rounded-full bg-secondary ps-2.5 pe-1 py-0.5 me-1.5 mb-1">
      <Text className="text-xs text-secondary-foreground me-1">{label}</Text>
      <Pressable
        onPress={onRemove}
        className="rounded-full p-0.5"
        accessible={true}
        accessibilityRole="button"
        accessibilityLabel={`Quitar ${label}`}
      >
        <X size={12} color={colors.mutedForeground} strokeWidth={2.5} />
      </Pressable>
    </View>
  );
}

/**
 * Combobox (web-first): por defecto el dropdown es un overlay flotante
 * (`mode="popup"`) que NO empuja el contenido. El modo `select` (inline) queda
 * disponible si alguna pantalla lo necesita. Soporta navegación por teclado:
 * ↑/↓ mueven el resaltado, Enter selecciona, Escape cierra, y tipear filtra.
 *
 * ⚠️ z-index (RN-web): el `z-50` del overlay NO alcanza a elevarlo sobre el
 * contenido que sigue (zIndex solo aplica entre siblings). Para que el dropdown
 * flote, el CONTENEDOR que es sibling del contenido de abajo debe llevar
 * `relative z-<n>` (patrón existente: TaxpayerBar `z-10`, emitir `z-40/30/20/10`).
 */
export function Combobox({
  className,
  options,
  value,
  onValueChange,
  placeholder = "Seleccionar...",
  searchPlaceholder = "Buscar...",
  emptyText = "Sin resultados",
  multiple = false,
  selectedValues = [],
  onSelectedValuesChange,
  groups,
  renderItem: renderItemProp,
  invalid = false,
  disabled = false,
  clearable = false,
  autoHighlight = false,
  mode = "popup",
  triggerClassName,
  footer,
  ...props
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const colors = useThemeColors();
  const containerRef = useRef<any>(null);

  // Cierra el dropdown al hacer clic/tap fuera (issue #81). Sobre `mousedown`
  // (no `click`) para que el clic externo cierre ANTES de accionar el elemento
  // que recibió el clic.
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onDocMouseDown = (e: MouseEvent) => {
      const el = containerRef.current as unknown as HTMLElement | null;
      if (el && !el.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  const allOptions = useMemo(
    () => (groups ? groups.flatMap((g) => g.options) : options),
    [groups, options]
  );

  const selected = allOptions.find((o) => o.value === value);

  const isSelected = useCallback(
    (val: string) => (multiple ? selectedValues.includes(val) : val === value),
    [multiple, selectedValues, value]
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((o) => o.label.toLowerCase().includes(q));
  }, [allOptions, search]);

  const handleSelect = (val: string) => {
    if (multiple) {
      const next = selectedValues.includes(val)
        ? selectedValues.filter((v) => v !== val)
        : [...selectedValues, val];
      onSelectedValuesChange?.(next);
    } else {
      onValueChange?.(val);
      setOpen(false);
    }
    setSearch("");
    setHighlightedIndex(0);
  };

  const handleClear = () => {
    if (multiple) {
      onSelectedValuesChange?.([]);
    } else {
      onValueChange?.("");
    }
  };

  const hasValue = multiple ? selectedValues.length > 0 : !!value;

  const triggerLabel = multiple
    ? selectedValues.length > 0
      ? `${selectedValues.length} seleccionado(s)`
      : placeholder
    : selected?.label ?? placeholder;

  // Navegación por teclado (web). react-native-web REEMPLAZA `onKeyDown` del
  // `TextInput` por su handler interno (que delega en `onKeyPress`), así que
  // toda la navegación va por `onKeyPress`: ↑/↓ mueven el resaltado y Escape
  // cierra. Enter lo cubre `onSubmitEditing` (web y nativo).
  const handleKeyPress = (e: {
    nativeEvent?: { key?: string };
    key?: string;
    preventDefault?: () => void;
  }) => {
    const key = e.nativeEvent?.key ?? e.key;
    if (key === "ArrowDown") {
      e.preventDefault?.();
      setHighlightedIndex((i) => Math.min(i + 1, filteredOptions.length - 1));
    } else if (key === "ArrowUp") {
      e.preventDefault?.();
      setHighlightedIndex((i) => Math.max(i - 1, 0));
    } else if (key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <View
      ref={containerRef}
      className={cn(mode === "popup" && "relative z-50", className)}
      {...props}
    >
      {/* Trigger */}
      <Pressable
        className={cn(
          "flex-row items-center justify-between min-h-12 px-4 rounded-md border bg-background",
          invalid ? "border-destructive" : "border-input",
          disabled && "opacity-50",
          mode === "popup" && "bg-secondary",
          triggerClassName
        )}
        onPress={() => !disabled && setOpen((s) => !s)}
        disabled={disabled}
        accessible={true}
        accessibilityRole="button"
        accessibilityLabel={selected ? `Seleccionado: ${selected.label}` : placeholder}
        accessibilityState={{ disabled, expanded: open }}
      >
        <Text
          className={cn(
            "text-base flex-1",
            hasValue ? "text-foreground" : "text-muted-foreground",
            invalid && "text-destructive"
          )}
          numberOfLines={1}
        >
          {triggerLabel}
        </Text>
        <View className="flex-row items-center">
          {clearable && hasValue && (
            <Pressable
              onPress={() => handleClear()}
              className="p-1 me-1"
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel="Limpiar selección"
            >
              <X size={14} color={colors.mutedForeground} strokeWidth={2} />
            </Pressable>
          )}
          {open ? (
            <ChevronUp size={16} color={colors.mutedForeground} strokeWidth={2} />
          ) : (
            <ChevronDown size={16} color={colors.mutedForeground} strokeWidth={2} />
          )}
        </View>
      </Pressable>

      {/* Multi-select chips */}
      {multiple && selectedValues.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2">
          <View className="flex-row flex-wrap">
            {selectedValues.map((val) => {
              const opt = allOptions.find((o) => o.value === val);
              return opt ? (
                <Chip
                  key={val}
                  label={opt.label}
                  onRemove={() =>
                    onSelectedValuesChange?.(selectedValues.filter((v) => v !== val))
                  }
                />
              ) : null;
            })}
          </View>
        </ScrollView>
      )}

      {/* Dropdown. `popup` → overlay absoluto que flota sobre el contenido (no
          empuja ni estira el layout); `select` → inline debajo del trigger. */}
      {open ? (
        <View
          className={cn(
            "overflow-hidden rounded-md border border-input bg-card",
            mode === "popup" ? "absolute left-0 right-0 top-full z-50 mt-1 shadow-lg" : "mt-1"
          )}
        >
          <TextInput
            className="min-h-10 border-b border-input bg-background px-3 text-foreground text-base"
            placeholder={searchPlaceholder}
            placeholderTextColor={colors.mutedForeground}
            value={search}
            onChangeText={(t) => {
              setSearch(t);
              setHighlightedIndex(0);
            }}
            autoFocus
            accessibilityLabel="Buscar opciones"
            onSubmitEditing={() => {
              const opt = filteredOptions[highlightedIndex];
              if (opt && !opt.disabled) handleSelect(opt.value);
            }}
            onKeyPress={(e) => handleKeyPress(e)}
          />
          <ScrollView
            style={{ maxHeight: 240 }}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {filteredOptions.length === 0 ? (
              <Text className="py-4 text-center text-muted-foreground">{emptyText}</Text>
            ) : (
              filteredOptions.map((item, idx) => {
                const sel = isSelected(item.value);
                const highlighted =
                  autoHighlight || highlightedIndex === idx;
                if (renderItemProp) {
                  return (
                    <Pressable
                      key={item.value}
                      onPress={() => !item.disabled && handleSelect(item.value)}
                      disabled={item.disabled}
                      className={cn(highlighted && !sel && "bg-accent/50", item.disabled && "opacity-40")}
                    >
                      {renderItemProp(item, sel)}
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    key={item.value}
                    onPress={() => !item.disabled && handleSelect(item.value)}
                    disabled={item.disabled}
                    className={cn(
                      "px-4 py-2.5",
                      sel || (highlighted && !sel) ? "bg-accent" : "",
                      item.disabled && "opacity-40"
                    )}
                    accessibilityRole="button"
                    accessibilityState={{ selected: sel }}
                  >
                    <Text className="text-foreground">{item.label}</Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          {footer ? (
            <View className="border-t border-input">{footer}</View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
