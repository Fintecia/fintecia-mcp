import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Combobox } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';
import { esRfcValido } from '@/lib/validar-rfc';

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
  const { effectiveRfc: rfc } = useTaxpayer();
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
        fetchApi('/api/clients', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
        }),
        fetchApi('/api/candidates', {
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
    const rfcNorm = form.rfc.trim().toUpperCase();
    if (!form.rfc || !form.razonSocial || !form.codigoPostal || !form.regimenFiscalReceptor || !form.usoCfdi) {
      setError('Completa rfc, razón social, C.P., régimen y uso CFDI.');
      return;
    }
    if (!esRfcValido(rfcNorm)) {
      setError('RFC inválido: 12 caracteres (persona moral) o 13 (persona física).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetchApi('/api/clients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxpayerRfc: rfc,
          action: 'create',
          rfc: rfcNorm,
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
    <Input
      value={form[key]}
      onChangeText={(t) => setForm((f) => ({ ...f, [key]: t }))}
      placeholder={placeholder}
      autoCapitalize={key === 'razonSocial' ? 'words' : 'characters'}
      autoCorrect={false}
    />
  );

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Clientes</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <View className="mb-6 flex-row items-center justify-between">
          <Text variant="muted" className="text-sm">RFC: {rfc}</Text>
          <View className="flex-row gap-2">
            <Button size="sm" textClassName="font-semibold" onPress={() => router.push({ pathname: '/emitir', params: { rfc } })}>
              Facturar
            </Button>
            <Button
              size="sm"
              variant="outline"
              textClassName="font-semibold"
              onPress={() => setShowForm((s) => !s)}
            >
              {showForm ? 'Cancelar' : 'Agregar'}
            </Button>
          </View>
        </View>

        {showForm ? (
          <View className="mb-6 gap-3 rounded-2xl border border-border bg-card p-5">
            <Text className="text-sm font-bold text-foreground">Nuevo cliente</Text>
            {field('rfc', 'RFC del receptor (ej. AAA010101AAA)')}
            {field('razonSocial', 'Razón social / nombre')}
            {field('codigoPostal', 'Código postal')}
            <Combobox
              options={toComboboxOptions(catalogos?.regimenFiscal ?? [])}
              value={form.regimenFiscalReceptor}
              onValueChange={(clave) => setForm((f) => ({ ...f, regimenFiscalReceptor: clave }))}
              placeholder="Régimen fiscal del receptor"
              searchPlaceholder="Buscar régimen..."
            />
            <Combobox
              options={toComboboxOptions(catalogos?.usoCfdi ?? [])}
              value={form.usoCfdi}
              onValueChange={(clave) => setForm((f) => ({ ...f, usoCfdi: clave }))}
              placeholder="Uso CFDI"
              searchPlaceholder="Buscar uso CFDI..."
            />
            {field('emails', 'Emails (separados por coma)')}
            <Button onPress={create} loading={saving} textClassName="font-semibold">
              Guardar
            </Button>
          </View>
        ) : null}

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
          </Text>
        ) : null}

        {candidates.length > 0 ? (
          <View className="mb-6">
            <Text variant="muted" className="mb-2 text-sm font-bold">
              Sugerencias desde tus facturas emitidas
            </Text>
            <View className="gap-2">
              {candidates.map((c) => (
                <View
                  key={c.rfc}
                  className="flex-row items-center justify-between rounded-xl border border-border bg-card px-4 py-3"
                >
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-foreground">
                      {c.nombre ?? c.rfc}
                    </Text>
                    <Text variant="muted" className="text-xs">{c.rfc}</Text>
                  </View>
                  <Button size="sm" variant="outline" textClassName="text-xs font-semibold" onPress={() => addCandidate(c)}>
                    Agregar
                  </Button>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : clients.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            Todavía no tienes clientes. Agrega el primero.
          </Text>
        ) : (
          <View className="gap-3">
            {clients.map((c) => (
              <View key={c.id} className="rounded-2xl border border-border bg-card p-4">
                <Text className="text-[15px] font-bold text-foreground">{c.razonSocial}</Text>
                <Text variant="muted" className="mt-1 text-sm">
                  {c.rfc} · {c.usoCfdi} · {c.codigoPostal}
                </Text>
                {c.emails?.length ? (
                  <Text variant="muted" className="mt-1 text-xs">{c.emails.join(', ')}</Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
