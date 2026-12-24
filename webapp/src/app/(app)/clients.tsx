import { useEffect, useRef, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Combobox } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { ListToolbar } from '@/components/ListToolbar';
import { ShowMoreButton } from '@/components/ShowMoreButton';
import { useListQuery } from '@/lib/list';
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

// RFC genéricos del SAT (receptores sin RFC identificable). "616" = Sin obligaciones
// fiscales; "S01" = Sin efectos fiscales (default seguro, editable en el form).
const RFC_GENERICOS = {
  publico: { rfc: 'XAXX010101000', razonSocial: 'PÚBLICO EN GENERAL', regimenFiscalReceptor: '616', usoCfdi: 'S01' },
  extranjero: { rfc: 'XEXX010101000', razonSocial: 'EXTRANJERO', regimenFiscalReceptor: '616', usoCfdi: 'S01' },
} as const;

const PAGE_SIZE = 25;

/**
 * Catálogo de clientes (receptores). Modo `server` de `useListQuery`: el search
 * + la paginación van al backend (`POST /api/clients` → `listPage`), la pantalla
 * solo muestra la página actual. Las sugerencias (candidatos desde CFDI emitidos)
 * viven aparte, igual que antes.
 */
export default function ClientsScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();
  const { catalogos } = useCatalogos();

  const list = useListQuery<Client, 'all'>(
    {
      mode: 'server',
      loadPage: async ({ query, page, pageSize }) => {
        const res = await fetchApi('/api/clients', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc, action: 'listPage', query, page, pageSize }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
        return {
          items: Array.isArray(data.items) ? data.items : [],
          hasMore: data.hasMore === true,
        };
      },
    },
    'all',
    { pageSize: PAGE_SIZE, key: rfc },
  );

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // W1: nombre del candidato recién precargado (mientras no sea null, el form
  // queda resaltado + muestra "Cliente precargado" y se limpia a los ~1.5s).
  const [precargado, setPrecargado] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

  // Limpia el timer de resaltado al desmontar (evita setState sobre unmount).
  useEffect(() => {
    return () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    };
  }, []);

  // Candidatos a clientes desde los CFDI emitidos locales (independiente del listado).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi('/api/candidates', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc }),
        });
        const data = await res.json();
        if (!cancelled) setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      } catch {
        // los candidatos son opcionales; el listado no depende de ellos
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc]);

  const save = async () => {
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
        body: JSON.stringify(
          editingId
            ? {
                taxpayerRfc: rfc,
                action: 'update',
                clientId: editingId,
                razonSocial: form.razonSocial,
                codigoPostal: form.codigoPostal,
                regimenFiscalReceptor: form.regimenFiscalReceptor,
                usoCfdi: form.usoCfdi,
                emails: form.emails ? form.emails.split(',').map((e) => e.trim()).filter(Boolean) : [],
              }
            : {
                taxpayerRfc: rfc,
                action: 'create',
                rfc: rfcNorm,
                razonSocial: form.razonSocial,
                codigoPostal: form.codigoPostal,
                regimenFiscalReceptor: form.regimenFiscalReceptor,
                usoCfdi: form.usoCfdi,
                emails: form.emails ? form.emails.split(',').map((e) => e.trim()).filter(Boolean) : [],
              },
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo guardar');
      setForm(EMPTY_FORM);
      setEditingId(null);
      setShowForm(false);
      list.reload();
    } catch (e) {
      setError(`No se pudo guardar: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const editar = (c: Client) => {
    setForm({
      rfc: c.rfc,
      razonSocial: c.razonSocial,
      codigoPostal: c.codigoPostal,
      regimenFiscalReceptor: c.regimenFiscalReceptor,
      usoCfdi: c.usoCfdi,
      emails: c.emails?.join(', ') ?? '',
    });
    setEditingId(c.id);
    setShowForm(true);
  };

  const eliminar = async (c: Client) => {
    setError(null);
    try {
      const res = await fetchApi('/api/clients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action: 'delete', clientId: c.id }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? 'no se pudo eliminar');
      }
      list.reload();
    } catch (e) {
      setError(`No se pudo eliminar: ${String(e)}`);
    }
  };

  const copiarRfc = (c: Client) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(c.rfc).catch(() => undefined);
    }
  };

  const addCandidate = (c: Candidate) => {
    setForm({ ...EMPTY_FORM, rfc: c.rfc, razonSocial: c.nombre ?? '' });
    setEditingId(null);
    setShowForm(true);
    // W1: hace visible que el form se abrió Y se pobló (scroll arriba + resaltado).
    setPrecargado(c.nombre ?? c.rfc);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setPrecargado(null), 1500);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const ignoreCandidate = async (c: Candidate) => {
    try {
      await fetchApi('/api/candidates/ignore', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc: c.rfc }),
      });
      setCandidates((prev) => prev.filter((x) => x.rfc !== c.rfc));
    } catch {
      // el dismiss es best-effort; si falla, el candidato reaparece en el próximo fetch
    }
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

  const prefillGenerico = (key: keyof typeof RFC_GENERICOS) => {
    const g = RFC_GENERICOS[key];
    setForm((f) => ({ ...f, rfc: g.rfc, razonSocial: g.razonSocial, regimenFiscalReceptor: g.regimenFiscalReceptor, usoCfdi: g.usoCfdi }));
    setEditingId(null);
  };

  return (
    <ScrollView ref={scrollRef} className="flex-1 bg-background">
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
          <View
            className={`relative z-10 mb-6 gap-3 rounded-2xl border bg-card p-5 ${precargado ? 'border-primary' : 'border-border'}`}
          >
            {precargado ? (
              <Text className="text-xs font-semibold text-primary">
                Cliente precargado: {precargado}
              </Text>
            ) : null}
            <Text className="text-sm font-bold text-foreground">{editingId ? 'Editar cliente' : 'Nuevo cliente'}</Text>
            {!editingId ? (
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" variant="outline" onPress={() => prefillGenerico('publico')} textClassName="text-xs font-semibold">
                  Público en general
                </Button>
                <Button size="sm" variant="outline" onPress={() => prefillGenerico('extranjero')} textClassName="text-xs font-semibold">
                  Extranjero
                </Button>
              </View>
            ) : null}
            {field('rfc', 'RFC del receptor (ej. AAA010101AAA)')}
            {field('razonSocial', 'Razón social / nombre')}
            {field('codigoPostal', 'Código postal')}
            <View className="relative z-20">
              <Combobox
                options={toComboboxOptions(catalogos?.regimenFiscal ?? [])}
                value={form.regimenFiscalReceptor}
                onValueChange={(clave) => setForm((f) => ({ ...f, regimenFiscalReceptor: clave }))}
                placeholder="Régimen fiscal del receptor"
                searchPlaceholder="Buscar régimen..."
              />
            </View>
            <View className="relative z-10">
              <Combobox
                options={toComboboxOptions(catalogos?.usoCfdi ?? [])}
                value={form.usoCfdi}
                onValueChange={(clave) => setForm((f) => ({ ...f, usoCfdi: clave }))}
                placeholder="Uso CFDI"
                searchPlaceholder="Buscar uso CFDI..."
              />
            </View>
            {field('emails', 'Emails (separados por coma)')}
            <Button onPress={save} loading={saving} textClassName="font-semibold">
              Guardar
            </Button>
          </View>
        ) : null}

        {error || list.error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error ?? list.error}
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
                  <View className="flex-row gap-2">
                    <Button size="sm" variant="ghost" textClassName="text-xs font-semibold text-muted" onPress={() => ignoreCandidate(c)}>
                      Ignorar
                    </Button>
                    <Button size="sm" variant="outline" textClassName="text-xs font-semibold" onPress={() => addCandidate(c)}>
                      Agregar
                    </Button>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <ListToolbar
          query={list.query}
          onQueryChange={list.setQuery}
          searchPlaceholder="Buscar cliente por razón social o RFC"
          chips={[]}
          filter={list.filter}
          onFilterChange={list.setFilter}
        />

        {list.loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : list.items.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {list.query ? 'Sin resultados para tu búsqueda.' : 'Todavía no tienes clientes. Agrega el primero.'}
          </Text>
        ) : (
          <View className="gap-3">
            {list.items.map((c) => (
              <View key={c.id} className="rounded-2xl border border-border bg-card p-4">
                <Text className="text-[15px] font-bold text-foreground">{c.razonSocial}</Text>
                <Text variant="muted" className="mt-1 text-sm">
                  {c.rfc} · {c.usoCfdi} · {c.codigoPostal}
                </Text>
                {c.emails?.length ? (
                  <Text variant="muted" className="mt-1 text-xs">{c.emails.join(', ')}</Text>
                ) : null}
                <View className="mt-3 flex-row flex-wrap gap-2">
                  <Button size="sm" variant="outline" textClassName="text-xs font-semibold" onPress={() => editar(c)}>
                    Editar
                  </Button>
                  <Button size="sm" variant="outline" textClassName="text-xs font-semibold" onPress={() => copiarRfc(c)}>
                    Copiar RFC
                  </Button>
                  <Button size="sm" variant="ghost" textClassName="text-xs font-semibold text-destructive" onPress={() => eliminar(c)}>
                    Eliminar
                  </Button>
                </View>
              </View>
            ))}
            <ShowMoreButton hasMore={list.hasMore} onLoadMore={list.loadMore} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}
