import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, ScrollView, ActivityIndicator, Modal, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { usePeriod } from '@/lib/period-context';
import { periodRange } from '@/lib/period';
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
import { formatMxn } from '@/lib/money';
import {
  sugerirCandidatos,
  matchRecibidaQuery,
  esRecibida,
  deriveProveedores,
} from '@/lib/vincular-factura';
import type { CfdiEntry } from '@/lib/cfdi';

interface Gasto {
  id: string;
  taxpayerId: string;
  concepto: string;
  monto: number;
  proveedorRfc?: string;
  proveedorNombre?: string;
  fecha?: string;
  cfdiUuid?: string;
  estadoFactura: 'pendiente_factura' | 'factura_recibida';
  createdAt: string;
  updatedAt: string;
}

type EstadoFilter = 'todas' | 'pendiente_factura' | 'factura_recibida';

const EMPTY_FORM = {
  concepto: '',
  monto: '',
  proveedorRfc: '',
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
  const { periodKey } = usePeriod();
  const range = periodRange(periodKey);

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
            from: range.from,
            to: range.to,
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
    { pageSize: PAGE_SIZE, key: `${rfc}:${periodKey}` },
  );

  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  // CFDI recibidos del RFC (emisores), cargados una vez para el buscador de
  // proveedores (issue #262) y el modal de vínculo. `null` mientras carga.
  const [recibidas, setRecibidas] = useState<CfdiEntry[] | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi('/api/cfdi', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ rfc: rfc ?? '', limit: 5000 }),
        });
        const data = (await res.json()) as { cfdis?: CfdiEntry[] };
        if (!res.ok) throw new Error('no se pudo cargar');
        if (!cancelled) setRecibidas((data.cfdis ?? []).filter(esRecibida));
      } catch (e) {
        if (!cancelled) setLinkError(`No se pudieron cargar las facturas: ${String(e)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc]);

  // Vínculo asistido (issue #262): modal para elegir la factura recibida que
  // corresponde al gasto. `vinculando` = gasto en proceso; `linkQuery` =
  // búsqueda dentro del modal. El matching es asistido (el usuario elige).
  const [vinculando, setVinculando] = useState<Gasto | null>(null);
  const [linkQuery, setLinkQuery] = useState('');

  const usoCfdiOptions = toComboboxOptions(catalogos?.usoCfdi ?? []);
  const formaPagoOptions = toComboboxOptions(catalogos?.formaPago ?? []);
  const proveedorOptions = deriveProveedores(recibidas ?? []).map((p) => ({
    value: p.rfc,
    label: p.nombre ? `${p.nombre} · ${p.rfc}` : p.rfc,
  }));

  const set = (patch: Partial<typeof EMPTY_FORM>) => setForm((f) => ({ ...f, ...patch }));

  // Al elegir un proveedor del buscador, guarda RFC + nombre (razón social).
  const setProveedor = (rfcProveedor: string) => {
    const proveedor = deriveProveedores(recibidas ?? []).find((p) => p.rfc === rfcProveedor);
    set({
      proveedorRfc: rfcProveedor,
      proveedorNombre: proveedor?.nombre ?? undefined,
    });
  };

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
          proveedorRfc: form.proveedorRfc.trim() || undefined,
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

  const marcar = async (
    action: 'markRecibida' | 'desmarcar',
    gastoId: string,
    cfdiUuid?: string,
  ) => {
    setMutatingId(gastoId);
    setError(null);
    try {
      const res = await fetchApi('/api/gastos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxpayerRfc: rfc, action, gastoId, cfdiUuid }),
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

  // Abre el modal de vínculo (issue #262). Las facturas recibidas ya están
  // cargadas en `recibidas` (useEffect al montar).
  const abrirVinculo = (gasto: Gasto) => {
    setVinculando(gasto);
    setLinkQuery('');
  };

  const confirmarRecibida = async (gastoId: string, cfdiUuid?: string) => {
    setVinculando(null);
    await marcar('markRecibida', gastoId, cfdiUuid);
  };

  const recibidasParaVincular = (): CfdiEntry[] => {
    if (!vinculando || !recibidas) return [];
    const q = linkQuery.trim();
    if (q === '') {
      return sugerirCandidatos(vinculando, recibidas);
    }
    return recibidas.filter((c) => matchRecibidaQuery(c, q));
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
          onPress={() =>
            pendiente ? void abrirVinculo(g) : void marcar('desmarcar', g.id)
          }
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
          <View className="relative z-10">
            <Text className="mb-1.5 text-sm font-semibold text-foreground">Proveedor (opcional)</Text>
            <Combobox
              options={proveedorOptions}
              value={form.proveedorRfc}
              onValueChange={setProveedor}
              placeholder="Buscar por RFC o razón social"
              searchPlaceholder="Buscar proveedor..."
              emptyText="Sin proveedores (descarga facturas para poblarlo)"
              clearable
            />
          </View>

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

      <Modal
        visible={vinculando !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setVinculando(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/50 p-4">
          <View className="max-h-[85%] w-full max-w-xl rounded-2xl border border-border bg-card p-5">
            <View className="mb-3 flex-row items-start justify-between gap-3">
              <View className="flex-1">
                <Text className="text-base font-bold text-foreground">Vincular factura</Text>
                {vinculando ? (
                  <Text variant="muted" className="mt-1 text-sm">
                    {vinculando.concepto} · {money(vinculando.monto)}
                  </Text>
                ) : null}
              </View>
              <Pressable onPress={() => setVinculando(null)} accessibilityRole="button">
                <Text variant="small" className="font-semibold text-muted-foreground">Cerrar</Text>
              </Pressable>
            </View>

            <Text variant="muted" className="mb-3 text-xs leading-relaxed">
              Elige la factura recibida que corresponde a este gasto, o búscala.
            </Text>

            <Input
              value={linkQuery}
              onChangeText={setLinkQuery}
              placeholder="Buscar por proveedor, RFC, serie, folio o UUID"
              autoCorrect={false}
              className="mb-3"
            />

            {linkError ? (
              <Text variant="small" className="mb-3 rounded-lg bg-destructive/10 p-3 text-destructive">
                {linkError}
              </Text>
            ) : null}

            {recibidas === null ? (
              <ActivityIndicator size="large" color="#0B57D0" className="my-8" />
            ) : recibidasParaVincular().length === 0 ? (
              <Text variant="muted" className="my-6 text-center text-sm">
                {linkQuery.trim() !== ''
                  ? 'Sin resultados para tu búsqueda.'
                  : 'No hay facturas recibidas que coincidan.'}
              </Text>
            ) : (
              <ScrollView className="mb-3 max-h-[40vh]">
                <View className="gap-2">
                  {recibidasParaVincular().map((c) => (
                    <Pressable
                      key={c.uuid}
                      onPress={() => void confirmarRecibida(vinculando!.id, c.uuid)}
                      className="rounded-xl border border-border px-3 py-2.5"
                      accessibilityRole="button"
                    >
                      <Text className="text-sm font-semibold text-foreground">
                        {c.emisorNombre ?? c.emisorRfc}
                      </Text>
                      <Text variant="muted" className="mt-0.5 text-xs">
                        {c.fecha?.slice(0, 10) ?? '—'} · {formatMxn(c.total)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            )}

            <Button
              variant="outline"
              onPress={() => void confirmarRecibida(vinculando!.id)}
              textClassName="text-sm font-semibold"
            >
              Marcar recibida sin vincular
            </Button>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
