import { useEffect, useMemo, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Combobox } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Price } from '@/components/ui/price';
import { ConceptoSearch } from '@/components/ConceptoSearch';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';
import { useProfile } from '@/lib/profile';
import { esMontoPositivo } from '@/lib/validar-factura';
import { facturaFileName, openPdfBase64 } from '@/components/pdf';

interface Client {
  id: string;
  rfc: string;
  razonSocial: string;
  codigoPostal: string;
  regimenFiscalReceptor: string;
  usoCfdi: string;
  emails: string[];
}

type IvaTipo = '16' | '8' | '0' | 'exento';

/** Tasa IVA por tipo (fracción): 16% general, 8% frontera, 0% tasa cero, exento. */
const IVA_TASA: Record<IvaTipo, number | null> = {
  '16': 0.16,
  '8': 0.08,
  '0': 0,
  'exento': null,
};

const IVA_OPCIONES: { key: IvaTipo; label: string }[] = [
  { key: '16', label: 'IVA 16%' },
  { key: '8', label: 'IVA 8% (frontera)' },
  { key: '0', label: 'IVA 0%' },
  { key: 'exento', label: 'Exento' },
];

interface ConceptoLine {
  id: string;
  claveProdServ: string;
  descripcion: string;
  cantidad: string;
  claveUnidad: string;
  valorUnitario: string;
  ivaTipo: IvaTipo;
}

let nextId = 1;
function nuevoConcepto(): ConceptoLine {
  return {
    id: `c${nextId++}`,
    claveProdServ: '',
    descripcion: '',
    cantidad: '1',
    claveUnidad: 'E48',
    valorUnitario: '',
    ivaTipo: '16',
  };
}

/**
 * Emisión "facturar en un clic" (webapp). Emisor + receptor + N conceptos
 * (colapsables, uno abierto a la vez). POSTea a /api/emitir.
 */
export default function EmitirScreen() {
  const { effectiveRfc: rfc } = useTaxpayer();
  const router = useRouter();
  const { catalogos } = useCatalogos();
  const { profile } = useProfile(rfc);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Régimen(es) y C.P. salen del perfil fiscal del taxpayer (S4), no de
  // hardcodes. El primario preselecciona; si hay varios se puede elegir.
  const regimenes = useMemo(() => {
    if (profile?.regimenesFiscales?.length) return profile.regimenesFiscales;
    return profile?.regimenFiscal ? [profile.regimenFiscal] : [];
  }, [profile]);

  const [regimen, setRegimen] = useState<string>('');
  const [lugarExpedicion, setLugarExpedicion] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);

  // Efectivo = override del usuario si lo cambió; si no, el primario del perfil.
  const regimenEfectivo = regimen || regimenes[0] || '';
  const lugarEfectivo = lugarExpedicion || profile?.codigoPostal || '';

  // Opciones de régimen del emisor = los regimenes configurados en el perfil,
  // con su descripción desde el catálogo SAT (S4: elegir, no ingresar).
  const regimenOptions = regimenes.map((clave) => {
    const desc = catalogos?.regimenFiscal.find((o) => o.clave === clave)?.descripcion;
    return { value: clave, label: desc ? `${clave} · ${desc}` : clave };
  });

  const [conceptos, setConceptos] = useState<ConceptoLine[]>([nuevoConcepto()]);
  const [openConceptId, setOpenConceptId] = useState<string | null>('c1');

  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ uuid: string; total: number; pdfBase64: string } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi('/api/clients', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taxpayerRfc: rfc, action: 'list' }),
        });
        const data = await res.json();
        if (!cancelled) setClients(Array.isArray(data) ? data : []);
      } catch {
        // el cliente puede no cargar; se muestra vacío
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc]);

  const selected = clients.find((c) => c.id === clientId) ?? null;

  const updateConcepto = (id: string, patch: Partial<ConceptoLine>) =>
    setConceptos((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const removeConcepto = (id: string) =>
    setConceptos((prev) => (prev.length > 1 ? prev.filter((c) => c.id !== id) : prev));

  const addConcepto = () => {
    const c = nuevoConcepto();
    setConceptos((prev) => [...prev, c]);
    // Minimizar los anteriores y abrir el nuevo.
    setOpenConceptId(c.id);
  };

  const lineas = conceptos.map((c) => {
    const cantidadNum = Number(c.cantidad);
    const valorNum = Number(c.valorUnitario);
    const ok = esMontoPositivo(c.cantidad) && esMontoPositivo(c.valorUnitario);
    const base = ok ? cantidadNum * valorNum : 0;
    const isExento = c.ivaTipo === 'exento';
    const tasa = IVA_TASA[c.ivaTipo];
    const iva = isExento ? 0 : base * (tasa ?? 0);
    return { c, base, iva, isExento, tasa };
  });
  const totalBase = lineas.reduce((s, l) => s + l.base, 0);
  const totalIva = lineas.reduce((s, l) => s + l.iva, 0);

  const emitir = async () => {
    if (!selected) {
      setError('Selecciona un cliente (receptor).');
      return;
    }
    for (const c of conceptos) {
      if (!c.claveProdServ) {
        setError('Cada concepto necesita una clave ProdServ.');
        return;
      }
      if (!c.descripcion.trim()) {
        setError('Cada concepto necesita una descripción.');
        return;
      }
      if (!esMontoPositivo(c.cantidad) || !esMontoPositivo(c.valorUnitario)) {
        setError('Cada concepto necesita cantidad y valor unitario válidos (mayores a cero).');
        return;
      }
    }

    setSending(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetchApi('/api/emitir', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          emisorRfc: rfc,
          emisorRegimenFiscal: regimenEfectivo,
          receptor: {
            rfc: selected.rfc,
            nombre: selected.razonSocial,
            codigoPostal: selected.codigoPostal,
            regimenFiscalReceptor: selected.regimenFiscalReceptor,
            usoCfdi: selected.usoCfdi,
          },
          conceptos: lineas.map((l) => ({
            claveProdServ: l.c.claveProdServ,
            cantidad: Number(l.c.cantidad),
            claveUnidad: l.c.claveUnidad,
            descripcion: l.c.descripcion.trim(),
            valorUnitario: Number(l.c.valorUnitario),
            objetoImp: '02',
            traslados: l.isExento
              ? [{ impuesto: '002', tipoFactor: 'Exento', tasaOCuota: null, base: 0, importe: 0 }]
              : [
                  {
                    impuesto: '002',
                    tipoFactor: 'Tasa',
                    tasaOCuota: l.tasa,
                    base: l.base,
                    importe: l.iva,
                  },
                ],
          })),
          formaPago: '03',
          metodoPago: 'PUE',
          moneda: 'MXN',
          exportacion: '01',
          lugarExpedicion: lugarEfectivo,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'no se pudo emitir');
      setResult(data);
    } catch (e) {
      setError(`No se pudo emitir: ${String(e)}`);
    } finally {
      setSending(false);
    }
  };

  // "Ver PDF" (issue #260): el PDF llega como base64. Abrirlo con un data-URL
  // (`Linking.openURL`) no es confiable en RN; acá se escribe al cache y se
  // abre con el viewer nativo (Quick Look / ACTION_VIEW), con fallback a
  // data-URL en web. Ver `@/components/pdf`.
  const abrirPdf = async () => {
    if (!result) return;
    try {
      await openPdfBase64(result.pdfBase64, facturaFileName(result.uuid));
    } catch {
      setError('No se pudo abrir el PDF. Intenta de nuevo.');
    }
  };

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/facturacion'))} />
        </HeaderLeft>
        <HeaderTitle>Facturar</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-4 text-sm">RFC emisor: {rfc}</Text>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
          </Text>
        ) : null}

        {result ? (
          <View className="gap-3 rounded-2xl border border-border bg-card p-5">
            <Text className="text-sm font-bold text-foreground">✓ Factura timbrada</Text>
            <Text className="text-sm text-foreground">UUID: {result.uuid}</Text>
            <Price amount={result.total} currency="MXN" locale="es-MX" textClassName="text-sm font-normal" />
            <Button
              textClassName="text-sm font-semibold"
              onPress={() => void abrirPdf()}
            >
              Ver PDF
            </Button>
            <Button
              variant="outline"
              textClassName="text-sm font-semibold"
              onPress={() => {
                setResult(null);
                setConceptos([nuevoConcepto()]);
                setOpenConceptId('c1');
              }}
            >
              Nueva factura
            </Button>
          </View>
        ) : (
          <View className="gap-4">
            {/* z-index escalonado (Emisor > Receptor > Conceptos > Total): los
                dropdowns (popup) de arriba flotan sobre las cards de abajo. El
                Collapsible de conceptos crea un stacking context (animación
                reanimated), por eso no alcanza con `z-50` solo en el Combobox. */}
            {/* Emisor */}
            <View className="relative z-40 gap-3 rounded-2xl border border-border bg-card p-5">
              <Text className="text-sm font-bold text-foreground">Emisor</Text>
              <View className="relative z-50">
                <Text className="mb-1.5 text-sm font-semibold text-foreground">Régimen fiscal</Text>
                <Combobox
                  options={regimenOptions}
                  value={regimenEfectivo}
                  onValueChange={setRegimen}
                  placeholder={
                    regimenOptions.length > 0 ? 'Elige uno de tus regimenes' : 'Sin regimenes configurados'
                  }
                  searchPlaceholder="Buscar régimen..."
                />
              </View>
              <Input
                value={lugarEfectivo}
                onChangeText={setLugarExpedicion}
                placeholder="C.P. lugar expedición"
              />
            </View>

            {/* Receptor */}
            <View className="relative z-30 gap-3 rounded-2xl border border-border bg-card p-5">
              <Text className="text-sm font-bold text-foreground">Receptor</Text>
              {loading ? (
                <ActivityIndicator size="small" color="#0B57D0" />
              ) : clients.length === 0 ? (
                <Text variant="muted" className="text-sm">
                  No tienes clientes. Agrégalos antes de facturar.
                </Text>
              ) : (
                <Combobox
                  options={clients.map((c) => ({
                    value: c.id,
                    label: `${c.razonSocial} · ${c.rfc}`,
                  }))}
                  value={clientId ?? ''}
                  onValueChange={(id) => setClientId(id || null)}
                  placeholder="Elige el receptor"
                  searchPlaceholder="Buscar cliente por nombre o RFC..."
                  mode="popup"
                />
              )}
            </View>

            {/* Conceptos (N, colapsables) */}
            <View className="relative z-20 gap-3 rounded-2xl border border-border bg-card p-5">
              <Text className="text-sm font-bold text-foreground">Conceptos</Text>
              {conceptos.map((c, idx) => (
                <Collapsible
                  key={c.id}
                  open={openConceptId === c.id}
                  onOpenChange={(o) => setOpenConceptId(o ? c.id : null)}
                  className="rounded-xl border border-border"
                >
                  <CollapsibleTrigger className="px-4 py-3">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 text-sm font-semibold text-foreground" numberOfLines={1}>
                        {c.claveProdServ
                          ? `${c.claveProdServ} · ${c.descripcion}`
                          : `Concepto ${idx + 1}`}
                      </Text>
                      <Text variant="muted" className="text-xs">
                        {openConceptId === c.id ? '▲' : '▼'}
                      </Text>
                    </View>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="gap-2 px-4 pb-4">
                    <ConceptoSearch
                      value={c.claveProdServ}
                      valueLabel={c.descripcion}
                      onSelect={(clave, desc) =>
                        updateConcepto(c.id, { claveProdServ: clave, descripcion: desc })
                      }
                    />
                    <Input
                      value={c.descripcion}
                      onChangeText={(t) => updateConcepto(c.id, { descripcion: t })}
                      placeholder="Descripción (libre)"
                      autoCorrect={false}
                    />
                    <View className="relative z-10 flex-row gap-3">
                      <Input
                        value={c.cantidad}
                        onChangeText={(t) => updateConcepto(c.id, { cantidad: t })}
                        placeholder="Cantidad"
                        keyboardType="decimal-pad"
                        className="flex-1"
                      />
                      <Combobox
                        className="flex-1"
                        options={toComboboxOptions(catalogos?.claveUnidad ?? [])}
                        value={c.claveUnidad}
                        onValueChange={(v) => updateConcepto(c.id, { claveUnidad: v })}
                        placeholder="Unidad"
                        mode="popup"
                      />
                    </View>
                    <Input
                      value={c.valorUnitario}
                      onChangeText={(t) => updateConcepto(c.id, { valorUnitario: t })}
                      placeholder="Valor unitario (MXN)"
                      keyboardType="decimal-pad"
                    />
                    <View>
                      <Text className="mb-2 text-sm font-semibold text-foreground">IVA</Text>
                      <View className="flex-row gap-2">
                        {IVA_OPCIONES.map((op) => (
                          <Pressable
                            key={op.key}
                            onPress={() => updateConcepto(c.id, { ivaTipo: op.key })}
                            className={`flex-1 items-center rounded-lg border px-3 py-2.5 ${
                              c.ivaTipo === op.key ? 'border-primary bg-accent' : 'border-border bg-card'
                            }`}
                            accessibilityRole="button"
                          >
                            <Text
                              className={`text-sm font-semibold ${
                                c.ivaTipo === op.key ? 'text-primary' : 'text-foreground'
                              }`}
                            >
                              {op.label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                    {conceptos.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        textClassName="text-xs font-semibold text-destructive"
                        onPress={() => removeConcepto(c.id)}
                      >
                        Quitar
                      </Button>
                    ) : null}
                  </CollapsibleContent>
                </Collapsible>
              ))}
              <Button variant="outline" textClassName="font-semibold" onPress={addConcepto}>
                Agregar concepto
              </Button>
            </View>

            {/* Total */}
            <View className="relative z-10 gap-2 rounded-2xl border border-border bg-card p-5">
              <View className="flex-row justify-between">
                <Text variant="muted" className="text-sm">Subtotal</Text>
                <Price amount={totalBase} currency="MXN" locale="es-MX" textClassName="text-sm font-normal" />
              </View>
              <View className="flex-row justify-between">
                <Text variant="muted" className="text-sm">IVA</Text>
                <Price amount={totalIva} currency="MXN" locale="es-MX" textClassName="text-sm font-normal" />
              </View>
              <View className="flex-row justify-between">
                <Text className="text-sm font-bold text-foreground">Total</Text>
                <Price amount={totalBase + totalIva} currency="MXN" locale="es-MX" textClassName="text-sm font-bold" />
              </View>
            </View>

            <Button onPress={emitir} loading={sending} textClassName="text-[15px] font-semibold">
              Facturar en un clic
            </Button>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
