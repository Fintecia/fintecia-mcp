import { useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView } from 'react-native';

export interface SelectOption {
  clave: string;
  /** Descripción opcional (p.ej. catálogo SAT). Si vacía, se muestra solo la clave. */
  descripcion?: string;
}

interface SearchableSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (clave: string) => void;
  placeholder?: string;
}

function normalize(s: string): string {
  return s.trim().toLowerCase();
}

function label(o: SelectOption): string {
  return o.descripcion ? `${o.clave} · ${o.descripcion}` : o.clave;
}

/**
 * Combobox con buscador (presentacional): recibe `options` y devuelve la clave
 * seleccionada. No fetchea nada — la fuente la decide la pantalla (catálogos
 * del backend, RFCs del keychain, etc.).
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = options.find((o) => o.clave === value) ?? null;

  const filtered = useMemo(() => {
    const q = normalize(query);
    if (!q) return options;
    return options.filter(
      (o) => normalize(o.clave).includes(q) || normalize(o.descripcion ?? '').includes(q),
    );
  }, [options, query]);

  const select = (clave: string) => {
    onChange(clave);
    setOpen(false);
    setQuery('');
  };

  return (
    <View className="gap-1">
      <Pressable
        onPress={() => setOpen((s) => !s)}
        className="flex-row items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5"
      >
        <Text className={`text-sm ${selected ? 'text-[#1F2937]' : 'text-[#6B7280]'}`}>
          {selected ? label(selected) : (placeholder ?? 'Seleccionar')}
        </Text>
        <Text className="text-sm text-[#6B7280]">{open ? '▲' : '▼'}</Text>
      </Pressable>

      {open ? (
        <View className="gap-2 rounded-lg border border-[#E5E7EB] bg-white p-3">
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar"
            autoCapitalize="none"
            autoCorrect={false}
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#1F2937]"
          />
          <ScrollView style={{ maxHeight: 240 }} keyboardShouldPersistTaps="handled">
            {filtered.length === 0 ? (
              <Text className="py-2 text-sm text-[#6B7280]">Sin resultados.</Text>
            ) : (
              filtered.map((o) => (
                <Pressable
                  key={o.clave}
                  onPress={() => select(o.clave)}
                  className={`rounded-lg px-3 py-2 active:bg-[#F3F6FC] ${
                    o.clave === value ? 'bg-[#EDF3FC]' : ''
                  }`}
                >
                  <Text className="text-sm text-[#1F2937]">{label(o)}</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
