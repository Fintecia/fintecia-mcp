import { useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { useProfile } from '@/lib/profile';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Combobox } from '@/components/ui/combobox';
import { ListToolbar } from '@/components/ListToolbar';
import { ShowMoreButton } from '@/components/ShowMoreButton';
import { useListQuery } from '@/lib/list';
import { buildPedirFacturaMessage } from '@/lib/pedir-factura';

interface Gasto {
  id: string;
  taxpayerId: string;
  concepto: string;
  monto: number;
  proveedorRfc?: string;
  proveedorNombre?: string;
  fecha?: string;
  estadoFactura: 'pendiente_factura' | 'factura_recibida';
  createdAt: string;
  updatedAt: string;
}

type EstadoFilter = 'todas' | 'pendiente_factura' | 'factura_recibida';

const EMPTY_FORM = {
  concepto: '',
  monto: '',
  proveedorNombre: '',
  usoCfdi: '',
  formaPago: '',
};

const PAGE_SIZE = 25;

const money = (n: number) => `$ ${n.toFixed(2)}`;

/** "clave · descripción" para un catálogo SAT, o la clave cruda si no está. */
function catalogoLabel(
  items: { clave: string; descripcion: string }[] | undefined,
  clave: string,
): string {
  const item = items?.find((o) => o.clave === clave);
  return item ? `${item.clave} · ${item.descripcion}` : clave;
}

/**
 * "Pedir factura" (webapp): el receptor registra un gasto (el concepto/monto son
 * para identificarlo) y comparte SOLO sus datos fiscales (RFC + razón social +
 * C.P. + régimen + uso CFDI + forma de pago) vía el share sheet del sistema
 * (`navigator.share`), para que el proveedor emita la factura nominativa. El
 * usuario elige a quién/envío; no hace falta el teléfono del proveedor.
 */
export default function GastosScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();
  const { catalogos } = useCatalogos();
  const { profile } = useProfile(rfc);

  const list = useListQuery<Gasto, EstadoFilter>(
    {
      mode: 'server',
      loadPage: async ({ query, filter, page, pageSize }) => {
        const res = await fetchApi('/api/gastos', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            taxpayerRfc: rfc,
            action: 'listPage',
            query,
            page,
            pageSize,
            estadoFactura: filter === 'todas' ? undefined : filter,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'no se pudo listar');
        return {
          items: Array.isArray(data.items) ? data.items : [],
          hasMore: data.hasMore === true,
        };
      },
    },
    'todas',
    { pageSize: PAGE_SIZE, key: rfc },
  );

  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const usoCfdiOptions = toComboboxOptions(catalogos?.usoCfdi ?? []);
  const formaPagoOptions = toComboboxOptions(catalogos?.formaPago ?? []);

  const set = (patch: Partial<typeof EMPTY_FORM>) => setForm((f) => ({ ...f, ...patch }));

  const guardarGasto = async (): Promise<boolean> => {
    const monto = Number(form.monto);
    if (!form.concepto.trim() || !form.monto.trim() || !Number.isFinite(monto) || monto <= 0) {
      setError('Completa el concepto y un monto mayor a cero.');
      return false;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxpayerRfc: rfc,
          action: 'create',
          concepto: form.concepto.trim(),
          monto,
          proveedorNombre: form.proveedorNombre.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo crear');
      return true;
    } catch (e) {
      setError(`No se pudo crear: ${String(e)}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const create = async () => {
    if (await guardarGasto()) {
      setForm(EMPTY_FORM);
      list.reload();
    }
  };

  const compartir = async () => {
    if (!form.usoCfdi) {
      setError('Selecciona el uso de CFDI.');
      return;
    }
    const razonSocial = profile?.razonSocial ?? '';
    const codigoPostal = profile?.codigoPostal ?? '';
    if (!razonSocial || !codigoPostal) {
      setError('Tu perfil fiscal aún no está listo. Esperá un momento y volvé a intentar.');
      return;
    }
    // Captura los datos ANTES de guardar/resetear (issue #83: guarda y recién
    // después comparte, para que el gasto quede persistido).
    const usoCfdi = form.usoCfdi;
    const formaPago = form.formaPago;
    if (!(await guardarGasto())) return;
    setForm(EMPTY_FORM);
    list.reload();

    const message = buildPedirFacturaMessage({
      rfc,
      razonSocial,
      codigoPostal,
      regimen: catalogoLabel(catalogos?.regimenFiscal, profile?.regimenFiscal ?? ''),
      usoCfdi: catalogoLabel(catalogos?.usoCfdi, usoCfdi),
      formaPago: formaPago ? catalogoLabel(catalogos?.formaPago, formaPago) : undefined,
    });
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
      | {
          share?: (data: { text: string; title?: string }) => Promise<void>;
          clipboard?: { writeText?: (t: string) => Promise<void> };
        }
      | undefined;
    try {
      if (typeof nav?.share === 'function') {
        await nav.share({ text: message, title: 'Pedir factura' });
        // Confirma visiblemente el share exitoso (issue #260 / W11): antes solo
        // el fallback de clipboard mostraba "✓ copiado"; el share quedaba mudo.
        setShared(true);
        setTimeout(() => setShared(false), 4000);
      } else if (typeof nav?.clipboard?.writeText === 'function') {
        await nav.clipboard.writeText(message);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      } else {
        setError('Tu navegador no permite compartir; copiá el mensaje a mano.');
      }
    } catch {
      // El usuario canceló el share sheet. Sin error.
    }
  };

  const marcar = async (action: 'markRecibida' | 'desmarcar', gastoId: string) => {
    setMutatingId(gastoId);
    setError(null);
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action, gastoId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo actualizar');
      list.reload();
    } catch (e) {
      setError(`No se pudo actualizar: ${String(e)}`);
    } finally {
      setMutatingId(null);
    }
  };

  const chips = [
    { value: 'todas' as const, label: 'Todas' },
    { value: 'pendiente_factura' as const, label: 'Pendientes' },
    { value: 'factura_recibida' as const, label: 'Recibidas' },
  ];

  const renderGasto = (g: Gasto) => {
    const pendiente = g.estadoFactura === 'pendiente_factura';
    return (
      <View key={g.id} className="rounded-2xl border border-border bg-card p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[15px] font-bold text-foreground">{g.concepto}</Text>
            {g.proveedorNombre ? (
              <Text variant="muted" className="mt-0.5 text-sm">{g.proveedorNombre}</Text>
            ) : null}
            {g.fecha ? (
              <Text variant="muted" className="mt-0.5 text-xs">{g.fecha}</Text>
            ) : null}
          </View>
          <Text className="text-[15px] font-bold text-foreground">{money(g.monto)}</Text>
        </View>
        <Button
          variant="outline"
          size="sm"
          loading={mutatingId === g.id}
          textClassName="text-sm font-semibold"
          className="mt-3"
          onPress={() => marcar(pendiente ? 'markRecibida' : 'desmarcar', g.id)}
        >
          {pendiente ? 'Marcar recibida' : 'Deshacer'}
        </Button>
      </View>
    );
  };

  return (
    <ScrollView className="flex-1 bg-background" keyboardShouldPersistTaps="handled">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace("/facturacion"))} />
        </HeaderLeft>
        <HeaderTitle>Pedir factura</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC: {rfc}</Text>

        {error || list.error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error ?? list.error}
          </Text>
        ) : null}

        <View className="relative z-10 mb-6 gap-3 rounded-2xl border border-border bg-card p-5">
          <Text className="text-sm font-bold text-foreground">Registrar gasto y pedir factura</Text>
          <Input
            value={form.concepto}
            onChangeText={(t) => set({ concepto: t })}
            placeholder="Concepto (ej. Papelería)"
            autoCorrect={false}
          />
          <Input
            value={form.monto}
            onChangeText={(t) => set({ monto: t })}
            placeholder="Monto (MXN)"
            keyboardType="decimal-pad"
          />
          <Input
            value={form.proveedorNombre}
            onChangeText={(t) => set({ proveedorNombre: t })}
            placeholder="Proveedor (opcional)"
            autoCapitalize="words"
            autoCorrect={false}
          />

          <View className="relative z-20">
            <Text className="mb-1.5 text-sm font-semibold text-foreground">Uso de CFDI</Text>
            <Combobox
              options={usoCfdiOptions}
              value={form.usoCfdi}
              onValueChange={(v) => set({ usoCfdi: v })}
              placeholder="Selecciona el uso de CFDI"
              searchPlaceholder="Buscar uso CFDI..."
            />
          </View>

          <View className="relative z-10">
            <Text className="mb-1.5 text-sm font-semibold text-foreground">Forma de pago (opcional)</Text>
            <Combobox
              options={formaPagoOptions}
              value={form.formaPago}
              onValueChange={(v) => set({ formaPago: v })}
              placeholder="Forma de pago"
              searchPlaceholder="Buscar forma de pago..."
              clearable
            />
          </View>

          <Button onPress={create} loading={saving} textClassName="text-[15px] font-semibold">
            Registrar
          </Button>

          <Button
            variant="outline"
            onPress={() => void compartir()}
            textClassName="text-sm font-semibold"
          >
            Compartir pedido
          </Button>

          {shared ? (
            <Text variant="small" className="rounded-lg bg-secondary p-3 text-foreground">
              Gasto registrado y pedido compartido ✓
            </Text>
          ) : null}

          {copied ? (
            <Text variant="small" className="rounded-lg bg-secondary p-3 text-foreground">
              Mensaje copiado al portapapeles ✓
            </Text>
          ) : null}
        </View>

        <ListToolbar
          query={list.query}
          onQueryChange={list.setQuery}
          searchPlaceholder="Buscar por concepto o proveedor"
          chips={chips}
          filter={list.filter}
          onFilterChange={list.setFilter}
        />

        {list.loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : list.items.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            {list.query ? 'Sin resultados para tu búsqueda.' : 'No tienes gastos todavía.'}
          </Text>
        ) : (
          <View className="gap-3">
            {list.items.map((g) => renderGasto(g))}
            <ShowMoreButton hasMore={list.hasMore} onLoadMore={list.loadMore} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}
