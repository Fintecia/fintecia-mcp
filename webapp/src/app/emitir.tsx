import { useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';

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
  // Guard de monto: la cantidad y el valor unitario deben ser números finitos
  // y estrictamente positivos. El producto `base <= 0` por sí solo no atrapa el
  // caso cantidad<0 && valorUnitario<0 (base positiva, pero sin sentido).
  const cantidadValida = Number.isFinite(cantidadNum) && cantidadNum > 0;
  const valorValido = Number.isFinite(valorNum) && valorNum > 0;

  const base = (cantidadValida ? cantidadNum : 0) * (valorValido ? valorNum : 0);
  const isExento = ivaTipo === 'exento';
  const tasaOCuota = ivaTipo === '16' ? 0.16 : ivaTipo === '0' ? 0 : null;
  const ivaImporte = isExento ? 0 : base * (tasaOCuota ?? 0);

  const traslados = isExento
    ? [{ impuesto: '002', tipoFactor: 'Exento', tasaOCuota: null, base: 0, importe: 0 }]
    : [{ impuesto: '002', tipoFactor: 'Tasa', tasaOCuota, base, importe: ivaImporte }];

  const emitir = async () => {
    if (!selected) {
      setError('Elegí un cliente antes de facturar.');
      return;
    }
    if (!descripcion.trim()) {
      setError('Completá la descripción del concepto.');
      return;
    }
    if (!cantidadValida || !valorValido) {
      setError('La cantidad y el valor unitario deben ser números mayores a cero.');
      return;
    }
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
            rfc: selected.rfc,
            nombre: selected.razonSocial,
            codigoPostal: selected.codigoPostal,
            regimenFiscalReceptor: selected.regimenFiscalReceptor,
            usoCfdi: selected.usoCfdi,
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
    <ScrollView className="flex-1 bg-[#F6F8FC]">
      <View className="mx-auto w-full max-w-[640px] px-6 py-8">
        <Text className="text-[22px] font-bold text-[#1F2937]">Facturar</Text>
        <Text className="mb-6 text-sm text-[#6B7280]">RFC emisor: {rfc}</Text>

        {error ? (
          <Text className="mb-4 rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
        ) : null}

        {result ? (
          <View className="gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-5">
            <Text className="text-sm font-bold text-[#1B873B]">✓ Factura timbrada</Text>
            <Text className="text-sm text-[#1F2937]">UUID: {result.uuid}</Text>
            <Text className="text-sm text-[#1F2937]">Total: $ {result.total.toFixed(2)}</Text>
            <Pressable
              onPress={() =>
                Linking.openURL(`data:application/pdf;base64,${result.pdfBase64}`)
              }
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              <Text className="text-sm font-semibold text-white">Ver PDF</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setResult(null);
                setDescripcion('');
                setValorUnitario('');
              }}
              className="items-center rounded-[10px] border border-[#E5E7EB] py-3"
            >
              <Text className="text-sm font-semibold text-[#1F2937]">Nueva factura</Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-4">
            <View>
              <Text className="mb-2 text-sm font-semibold text-[#1F2937]">Cliente (receptor)</Text>
              {loading ? (
                <ActivityIndicator size="small" color="#0B57D0" />
              ) : clients.length === 0 ? (
                <Text className="text-sm text-[#6B7280]">
                  No tenés clientes. Agregalos antes de facturar.
                </Text>
              ) : (
                <View className="gap-2">
                  {clients.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setClientId(c.id)}
                      className={`rounded-xl border px-4 py-3 ${
                        clientId === c.id ? 'border-[#0B57D0] bg-[#EDF3FC]' : 'border-[#E5E7EB] bg-white'
                      }`}
                    >
                      <Text className="text-sm font-semibold text-[#1F2937]">{c.razonSocial}</Text>
                      <Text className="text-xs text-[#6B7280]">{c.rfc} · {c.usoCfdi}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            <View className="gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-5">
              <Text className="text-sm font-bold text-[#1F2937]">Concepto</Text>
              <TextInput
                value={descripcion}
                onChangeText={setDescripcion}
                placeholder="Descripción (ej. Servicio de desarrollo)"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
              <View className="flex-row gap-3">
                <TextInput
                  value={cantidad}
                  onChangeText={setCantidad}
                  placeholder="Cantidad"
                  keyboardType="decimal-pad"
                  className="flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
                />
                <TextInput
                  value={valorUnitario}
                  onChangeText={setValorUnitario}
                  placeholder="Valor unitario (MXN)"
                  keyboardType="decimal-pad"
                  className="flex-[2] rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
                />
              </View>
              <TextInput
                value={claveProdServ}
                onChangeText={setClaveProdServ}
                placeholder="Clave ProdServ"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
              <TextInput
                value={regimen}
                onChangeText={setRegimen}
                placeholder="Régimen fiscal emisor (ej. 612)"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
              <TextInput
                value={lugarExpedicion}
                onChangeText={setLugarExpedicion}
                placeholder="C.P. lugar expedición"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />

              <View>
                <Text className="mb-2 text-sm font-semibold text-[#1F2937]">IVA</Text>
                <View className="flex-row gap-2">
                  {IVA_OPCIONES.map((op) => (
                    <Pressable
                      key={op.key}
                      onPress={() => setIvaTipo(op.key)}
                      className={`flex-1 items-center rounded-lg border px-3 py-2.5 ${
                        ivaTipo === op.key
                          ? 'border-[#0B57D0] bg-[#EDF3FC]'
                          : 'border-[#E5E7EB] bg-white'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          ivaTipo === op.key ? 'text-[#0B57D0]' : 'text-[#1F2937]'
                        }`}
                      >
                        {op.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View className="flex-row justify-between">
                <Text className="text-sm text-[#6B7280]">Subtotal</Text>
                <Text className="text-sm font-semibold text-[#1F2937]">$ {base.toFixed(2)}</Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-sm text-[#6B7280]">
                  {isExento ? 'Exento' : `IVA (${ivaTipo}%)`}
                </Text>
                <Text className="text-sm font-semibold text-[#1F2937]">
                  {isExento ? '—' : `$ ${ivaImporte.toFixed(2)}`}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-sm font-bold text-[#1F2937]">Total</Text>
                <Text className="text-sm font-bold text-[#1F2937]">
                  $ {(base + ivaImporte).toFixed(2)}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={emitir}
              disabled={sending}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="text-[15px] font-semibold text-white">Facturar en un clic</Text>
              )}
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
