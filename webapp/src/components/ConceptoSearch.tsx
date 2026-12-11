import { useEffect, useRef, useState } from 'react';
import { View, TextInput, Pressable, Text, ScrollView, ActivityIndicator } from 'react-native';
import { cn } from '@/lib/utils';

interface ConceptoSearchProps {
  /** Clave ProdServ seleccionada. */
  value: string;
  /** Descripción de la clave seleccionada (para mostrar clave · descripción). */
  valueLabel?: string;
  onSelect: (clave: string, descripcion: string) => void;
  placeholder?: string;
}

interface Resultado {
  clave: string;
  descripcion: string;
}

/**
 * Typeahead remoto para `c_ClaveProdServ`. Consulta el backend (`/api/catalogos/search`)
 * conforme el usuario tipea (debounced), muestra los matches inline y soporta
 * teclado (↑/↓ + Enter + Esc). El catálogo completo vive en Firestore (~50k
 * claves), por eso no se carga en un combobox local.
 */
export function ConceptoSearch({ value, valueLabel, onSelect, placeholder }: ConceptoSearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Resultado[]>([]);
  const [loading, setLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const selectedLabel = value ? (valueLabel ? `${value} · ${valueLabel}` : value) : '';

  const select = (r: Resultado) => {
    onSelect(r.clave, r.descripcion);
    setQuery('');
    setOpen(false);
    setResults([]);
  };

  const onFocus = () => {
    // Al enfocar, pasamos a modo búsqueda (input vacío + dropdown abierto).
    setOpen(true);
    setQuery('');
    setHighlighted(0);
  };

  const onQueryChange = (q: string) => {
    setQuery(q);
    setHighlighted(0);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!q.trim()) {
      setResults([]);
      setOpen(false);
      return;
    }
    setOpen(true);
    setLoading(true);
    timerRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/catalogos/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: q.trim() }),
        });
        const data = (await res.json()) as { items?: Resultado[] };
        setResults(Array.isArray(data.items) ? data.items : []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);
  };

  const selectHighlighted = () => {
    const r = results[highlighted];
    if (r) select(r);
  };

  const handleKeyDown = (e: {
    nativeEvent?: { key?: string };
    key?: string;
    preventDefault?: () => void;
  }) => {
    const key = e.nativeEvent?.key ?? e.key;
    if (key === 'ArrowDown') {
      e.preventDefault?.();
      setHighlighted((i) => Math.min(i + 1, results.length - 1));
    } else if (key === 'ArrowUp') {
      e.preventDefault?.();
      setHighlighted((i) => Math.max(i - 1, 0));
    } else if (key === 'Enter') {
      e.preventDefault?.();
      selectHighlighted();
    } else if (key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  // Cerrado → muestra la selección (texto normal); abierto → muestra el query.
  const inputValue = open ? query : selectedLabel;

  return (
    <View>
      <TextInput
        className="min-h-10 rounded-md border border-input bg-background px-3 text-foreground text-base"
        value={inputValue}
        onFocus={onFocus}
        onChangeText={onQueryChange}
        placeholder={placeholder ?? 'Buscar clave ProdServ...'}
        placeholderTextColor="#9ca3af"
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel="Buscar clave ProdServ"
        onSubmitEditing={selectHighlighted}
        onKeyDown={handleKeyDown}
      />
      {open ? (
        <View className="mt-1 overflow-hidden rounded-md border border-input bg-card">
          <ScrollView style={{ maxHeight: 200 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            {loading ? (
              <ActivityIndicator size="small" className="py-3" />
            ) : results.length === 0 ? (
              <Text className="py-4 text-center text-muted-foreground">Sin resultados</Text>
            ) : (
              results.map((r, i) => (
                <Pressable
                  key={r.clave}
                  onPress={() => select(r)}
                  className={cn('px-4 py-2.5', i === highlighted && 'bg-accent')}
                  accessibilityRole="button"
                >
                  <Text className="text-foreground">
                    <Text className="font-semibold">{r.clave}</Text>
                    {' · '}
                    {r.descripcion}
                  </Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
