import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import SearchableSelect from '@/components/SearchableSelect';
import { useCatalogos } from '@/lib/catalogos';

interface Client {
  id: string;
  rfc: string;
  razonSocial: string;
  codigoPostal: string;
  regimenFiscalReceptor: string;
  usoCfdi: string;
  emails: string[];
}

interface Candidate {
  rfc: string;
  nombre: string | null;
}

const EMPTY_FORM = {
  rfc: '',
  razonSocial: '',
  codigoPostal: '',
  regimenFiscalReceptor: '',
  usoCfdi: '',
  emails: '',
};

/**
 * Catálogo de clientes (receptores). Lee/crea vía el MCP (gateway dual):
 * `POST /api/clients` (same-origin, el MCP reenvía al backend con el token).
 */
export default function ClientsScreen() {
  const { rfc } = useLocalSearchParams<{ rfc: string }>();
  const router = useRouter();
  const { catalogos } = useCatalogos();
  const [clients, setClients] = useState<Client[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [clientsRes, candidatesRes] = await Promise.all([
        fetch('/api/clients', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
        }),
        fetch('/api/candidates', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        }),
      ]);
      const clientsData = await clientsRes.json();
      const candidatesData = await candidatesRes.json();
      if (!clientsRes.ok) throw new Error(clientsData.error ?? 'no se pudo listar');
      setClients(Array.isArray(clientsData) ? clientsData : []);
      setCandidates(
        Array.isArray(candidatesData.candidates) ? candidatesData.candidates : [],
      );
      setError(null);
    } catch (e) {
      setError(`No se pudo listar: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [rfc]);

  useEffect(() => {
    // Fetch inicial al montar. El setState ocurre tras el await (no síncrono
    // en el cuerpo del effect); el patrón es intencional para una SPA simple.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const create = async () => {
    if (!form.rfc || !form.razonSocial || !form.codigoPostal || !form.regimenFiscalReceptor || !form.usoCfdi) {
      setError('Completa rfc, razón social, C.P., régimen y uso CFDI.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxpayerRfc: rfc,
          action: 'create',
          rfc: form.rfc,
          razonSocial: form.razonSocial,
          codigoPostal: form.codigoPostal,
          regimenFiscalReceptor: form.regimenFiscalReceptor,
          usoCfdi: form.usoCfdi,
          emails: form.emails ? form.emails.split(',').map((e) => e.trim()).filter(Boolean) : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo crear');
      setForm(EMPTY_FORM);
      setShowForm(false);
      setLoading(true);
      await load();
    } catch (e) {
      setError(`No se pudo crear: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const addCandidate = (c: Candidate) => {
    setForm({ ...EMPTY_FORM, rfc: c.rfc, razonSocial: c.nombre ?? '' });
    setShowForm(true);
  };

  const field = (key: keyof typeof form, placeholder: string) => (
    <TextInput
      value={form[key]}
      onChangeText={(t) => setForm((f) => ({ ...f, [key]: t }))}
      placeholder={placeholder}
      autoCapitalize={key === 'razonSocial' ? 'words' : 'characters'}
      autoCorrect={false}
      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
    />
  );

  return (
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <View className="mb-6 flex-row items-center justify-between">
          <View>
            <Text className="text-[22px] font-bold text-[#1F2937]">Clientes</Text>
            <Text className="text-sm text-[#6B7280]">RFC: {rfc}</Text>
          </View>
          <View className="flex-row gap-2">
            <Pressable
              onPress={() => router.push({ pathname: '/emitir', params: { rfc } })}
              className="rounded-[10px] bg-[#0B57D0] px-4 py-2.5 active:bg-[#0842A0]"
            >
              <Text className="text-sm font-semibold text-white">Facturar</Text>
            </Pressable>
            <Pressable
              onPress={() => setShowForm((s) => !s)}
              className="rounded-[10px] border border-[#0B57D0] px-4 py-2.5 active:bg-[#EDF3FC]"
            >
              <Text className="text-sm font-semibold text-[#0B57D0]">
                {showForm ? 'Cancelar' : 'Agregar'}
              </Text>
            </Pressable>
          </View>
        </View>

        {showForm ? (
          <View className="mb-6 gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-5">
            <Text className="text-sm font-bold text-[#1F2937]">Nuevo cliente</Text>
            {field('rfc', 'RFC del receptor (ej. AAA010101AAA)')}
            {field('razonSocial', 'Razón social / nombre')}
            {field('codigoPostal', 'Código postal')}
            <SearchableSelect
              options={catalogos?.regimenFiscal ?? []}
              value={form.regimenFiscalReceptor}
              onChange={(clave) => setForm((f) => ({ ...f, regimenFiscalReceptor: clave }))}
              placeholder="Régimen fiscal del receptor"
            />
            <SearchableSelect
              options={catalogos?.usoCfdi ?? []}
              value={form.usoCfdi}
              onChange={(clave) => setForm((f) => ({ ...f, usoCfdi: clave }))}
              placeholder="Uso CFDI"
            />
            {field('emails', 'Emails (separados por coma)')}
            <Pressable
              onPress={create}
              disabled={saving}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="text-[15px] font-semibold text-white">Guardar</Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {error ? (
          <Text className="mb-4 rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
        ) : null}

        {candidates.length > 0 ? (
          <View className="mb-6">
            <Text className="mb-2 text-sm font-bold text-[#6B7280]">
              Sugerencias desde tus facturas emitidas
            </Text>
            <View className="gap-2">
              {candidates.map((c) => (
                <View
                  key={c.rfc}
                  className="flex-row items-center justify-between rounded-xl border border-[#E5E7EB] bg-white px-4 py-3"
                >
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-[#1F2937]">
                      {c.nombre ?? c.rfc}
                    </Text>
                    <Text className="text-xs text-[#6B7280]">{c.rfc}</Text>
                  </View>
                  <Pressable
                    onPress={() => addCandidate(c)}
                    className="rounded-lg border border-[#0B57D0] px-3 py-1.5"
                  >
                    <Text className="text-xs font-semibold text-[#0B57D0]">Agregar</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : clients.length === 0 ? (
          <Text className="mt-8 text-center text-sm text-[#6B7280]">
            Todavía no tienes clientes. Agrega el primero.
          </Text>
        ) : (
          <View className="gap-3">
            {clients.map((c) => (
              <View
                key={c.id}
                className="rounded-2xl border border-[#E5E7EB] bg-white p-4"
              >
                <Text className="text-[15px] font-bold text-[#1F2937]">{c.razonSocial}</Text>
                <Text className="mt-1 text-sm text-[#6B7280]">
                  {c.rfc} · {c.usoCfdi} · {c.codigoPostal}
                </Text>
                {c.emails?.length ? (
                  <Text className="mt-1 text-xs text-[#6B7280]">{c.emails.join(', ')}</Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
