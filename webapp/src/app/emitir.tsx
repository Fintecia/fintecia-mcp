import { useEffect, useState } from 'react';
import { View, Pressable, ScrollView, ActivityIndicator, Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';
import { esMontoPositivo, mensajeErrorEmision } from '../lib/validar-factura';

interface Client {
  id: string;
  rfc: string;
  razonSocial: string;
  codigoPostal: string;
  regimenFiscalReceptor: string;
  usoCfdi: string;
  emails: string[];
}

/**
 * Tipo de IVA del concepto. El SAT admite Tasa (16% o 0%) y Exento. La tasa
 * NO se hardcodea: depende del concepto y su tratamiento fiscal.
 */
type IvaTipo = '16' | '0' | 'exento';

const IVA_OPCIONES: { key: IvaTipo; label: string }[] = [
  { key: '16', label: 'IVA 16%' },
  { key: '0', label: 'IVA 0%' },
  { key: 'exento', label: 'Exento' },
];

/**
 * Emisión "facturar en un clic" (webapp). Recolecta receptor (del catálogo) +
 * un concepto con su tipo de IVA, arma el traslado y POSTea a /api/emitir (el
 * MCP firma/timbra y devuelve UUID + PDF en base64).
 */
export default function EmitirScreen() {
  const { rfc } = useLocalSearchParams<{ rfc: string }>();
  const router = useRouter();
  const { catalogos } = useCatalogos();
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [clientId, setClientId] = useState<string | null>(null);
  const [regimen, setRegimen] = useState('612');
  const [lugarExpedicion, setLugarExpedicion] = useState('97000');
  const [claveProdServ, setClaveProdServ] = useState('84111500');
  const [descripcion, setDescripcion] = useState('');
  const [cantidad, setCantidad] = useState('1');
  const [valorUnitario, setValorUnitario] = useState('');
  const [ivaTipo, setIvaTipo] = useState<IvaTipo>('16');

  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ uuid: string; total: number; pdfBase64: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/clients', {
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

  const cantidadNum = Number(cantidad);
  const valorNum = Number(valorUnitario);
  const cantidadValida = esMontoPositivo(cantidad);
  const valorValido = esMontoPositivo(valorUnitario);

  const base = (cantidadValida ? cantidadNum : 0) * (valorValido ? valorNum : 0);
  const isExento = ivaTipo === 'exento';
  const tasaOCuota = ivaTipo === '16' ? 0.16 : ivaTipo === '0' ? 0 : null;
  const ivaImporte = isExento ? 0 : base * (tasaOCuota ?? 0);

  const traslados = isExento
    ? [{ impuesto: '002', tipoFactor: 'Exento', tasaOCuota: null, base: 0, importe: 0 }]
    : [{ impuesto: '002', tipoFactor: 'Tasa', tasaOCuota, base, importe: ivaImporte }];

  const emitir = async () => {
    const error = mensajeErrorEmision({
      selected: selected !== null,
      descripcion,
      cantidad,
      valorUnitario,
    });
    if (error) {
      setError(error);
      return;
    }
    // `mensajeErrorEmision` ya garantizó que hay cliente (narrowing para TS).
    const cliente = selected!;
    setSending(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/emitir', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          emisorRfc: rfc,
          emisorRegimenFiscal: regimen,
          receptor: {
            rfc: cliente.rfc,
            nombre: cliente.razonSocial,
            codigoPostal: cliente.codigoPostal,
            regimenFiscalReceptor: cliente.regimenFiscalReceptor,
            usoCfdi: cliente.usoCfdi,
          },
          conceptos: [
            {
              claveProdServ,
              cantidad: cantidadNum,
              claveUnidad: 'E48',
              descripcion,
              valorUnitario: valorNum,
              objetoImp: '02',
              traslados,
            },
          ],
          formaPago: '03',
          metodoPago: 'PUE',
          moneda: 'MXN',
          exportacion: '01',
          lugarExpedicion,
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

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => router.back()} />
        </HeaderLeft>
        <HeaderTitle>Facturar</HeaderTitle>
      </Header>
      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        <Text variant="muted" className="mb-6 text-sm">RFC emisor: {rfc}</Text>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
          </Text>
        ) : null}

        {result ? (
          <View className="gap-3 rounded-2xl border border-border bg-card p-5">
            <Text className="text-sm font-bold text-foreground">✓ Factura timbrada</Text>
            <Text className="text-sm text-foreground">UUID: {result.uuid}</Text>
            <Text className="text-sm text-foreground">Total: $ {result.total.toFixed(2)}</Text>
            <Button
              textClassName="text-sm font-semibold"
              onPress={() => Linking.openURL(`data:application/pdf;base64,${result.pdfBase64}`)}
            >
              Ver PDF
            </Button>
            <Button
              variant="outline"
              textClassName="text-sm font-semibold"
              onPress={() => {
                setResult(null);
                setDescripcion('');
                setValorUnitario('');
              }}
            >
              Nueva factura
            </Button>
          </View>
        ) : (
          <View className="gap-4">
            <View>
              <Text className="mb-2 text-sm font-semibold text-foreground">Cliente (receptor)</Text>
              {loading ? (
                <ActivityIndicator size="small" color="#0B57D0" />
              ) : clients.length === 0 ? (
                <Text variant="muted" className="text-sm">
                  No tienes clientes. Agrégalos antes de facturar.
                </Text>
              ) : (
                <View className="gap-2">
                  {clients.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setClientId(c.id)}
                      className={`rounded-xl border px-4 py-3 ${
                        clientId === c.id
                          ? 'border-primary bg-accent'
                          : 'border-border bg-card'
                      }`}
                    >
                      <Text className="text-sm font-semibold text-foreground">{c.razonSocial}</Text>
                      <Text variant="muted" className="text-xs">
                        {c.rfc} · {c.usoCfdi}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            <View className="gap-3 rounded-2xl border border-border bg-card p-5">
              <Text className="text-sm font-bold text-foreground">Concepto</Text>
              <Input
                value={descripcion}
                onChangeText={setDescripcion}
                placeholder="Descripción (ej. Servicio de desarrollo)"
              />
              <View className="flex-row gap-3">
                <Input
                  value={cantidad}
                  onChangeText={setCantidad}
                  placeholder="Cantidad"
                  keyboardType="decimal-pad"
                  className="flex-1"
                />
                <Input
                  value={valorUnitario}
                  onChangeText={setValorUnitario}
                  placeholder="Valor unitario (MXN)"
                  keyboardType="decimal-pad"
                  className="flex-[2]"
                />
              </View>
              <Input
                value={claveProdServ}
                onChangeText={setClaveProdServ}
                placeholder="Clave ProdServ"
              />
              <View>
                <Text className="mb-1.5 text-sm font-semibold text-foreground">
                  Régimen fiscal emisor
                </Text>
                <Combobox
                  options={toComboboxOptions(catalogos?.regimenFiscal ?? [])}
                  value={regimen}
                  onValueChange={setRegimen}
                  placeholder="Régimen fiscal emisor"
                  searchPlaceholder="Buscar régimen..."
                />
              </View>
              <Input
                value={lugarExpedicion}
                onChangeText={setLugarExpedicion}
                placeholder="C.P. lugar expedición"
              />

              <View>
                <Text className="mb-2 text-sm font-semibold text-foreground">IVA</Text>
                <View className="flex-row gap-2">
                  {IVA_OPCIONES.map((op) => (
                    <Pressable
                      key={op.key}
                      onPress={() => setIvaTipo(op.key)}
                      className={`flex-1 items-center rounded-lg border px-3 py-2.5 ${
                        ivaTipo === op.key
                          ? 'border-primary bg-accent'
                          : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          ivaTipo === op.key ? 'text-primary' : 'text-foreground'
                        }`}
                      >
                        {op.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View className="flex-row justify-between">
                <Text variant="muted" className="text-sm">Subtotal</Text>
                <Text className="text-sm font-semibold text-foreground">$ {base.toFixed(2)}</Text>
              </View>
              <View className="flex-row justify-between">
                <Text variant="muted" className="text-sm">
                  {isExento ? 'Exento' : `IVA (${ivaTipo}%)`}
                </Text>
                <Text className="text-sm font-semibold text-foreground">
                  {isExento ? '—' : `$ ${ivaImporte.toFixed(2)}`}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-sm font-bold text-foreground">Total</Text>
                <Text className="text-sm font-bold text-foreground">
                  $ {(base + ivaImporte).toFixed(2)}
                </Text>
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
