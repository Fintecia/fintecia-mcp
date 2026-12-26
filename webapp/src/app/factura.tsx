import { useState } from 'react';
import { ScrollView, View, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCfdiDetail, type CfdiDetailData } from '@/lib/cfdi';
import { formatMxn } from '@/lib/money';
import { copyToClipboard } from '@/lib/clipboard';
import { fetchApi } from '@/lib/api';

/**
 * Factura (S6) — detalle de un CFDI local: campos/valores con botones de
 * copiar (UUID, RFC emisor/receptor, serie-folio), equivalente a
 * `cfdi_detail_screen.dart`. Sin backend.
 */
export default function FacturaScreen() {
  const { uuid } = useLocalSearchParams<{ uuid?: string }>();
  const router = useRouter();
  const { entry, data, loading, error } = useCfdiDetail(uuid);
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (label: string, value: string) => {
    await copyToClipboard(value);
    setCopied(label);
    setTimeout(() => setCopied((c) => (c === label ? null : c)), 1500);
  };

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/facturas'))} />
        </HeaderLeft>
        <HeaderTitle>Detalle de factura</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-3xl px-6 py-6">
        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : error ? (
          <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : entry || data ? (
          <View className="gap-4">
            <CfdiHeaderCard data={data} entry={entry} copied={copied} onCopy={copy} />
            {(data?.metodoPago ?? entry?.metodoPago) === 'PPD' ? (
              <RegistrarPagoCard facturaUuid={data?.uuid ?? entry?.uuid ?? ''} />
            ) : null}
            {data ? (
              <>
                <PartyCard title="Emisor" data={data} side="emisor" copied={copied} onCopy={copy} />
                <PartyCard title="Receptor" data={data} side="receptor" copied={copied} onCopy={copy} />
                <FiscalesCard data={data} />
              </>
            ) : null}
          </View>
        ) : (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No se encontró la factura.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

function CfdiHeaderCard({ data, entry, copied, onCopy }: {
  data: CfdiDetailData | null;
  entry: ReturnType<typeof useCfdiDetail>['entry'];
  copied: string | null;
  onCopy: (label: string, value: string) => void;
}) {
  const tipo = data?.tipoDeComprobante ?? entry?.tipoDeComprobante ?? '';
  const uuid = data?.uuid ?? entry?.uuid ?? '';
  return (
    <View className="rounded-2xl border border-border bg-card p-5">
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-foreground">
          {tipo === 'I' ? 'Ingreso' : tipo === 'E' ? 'Egreso' : tipo === 'P' ? 'Pago' : tipo === 'N' ? 'Nómina' : 'CFDI'}
        </Text>
        {data?.estatus === 'cancelado' ? (
          <Text className="text-xs font-semibold text-destructive">Cancelado</Text>
        ) : (
          <Text className="text-xs font-semibold text-foreground">Vigente</Text>
        )}
      </View>
      <View className="mt-3">
        <CopyRow label="UUID" value={uuid} mono copied={copied === 'UUID'} onCopy={() => onCopy('UUID', uuid)} />
        {data?.serie || data?.folio ? (
          <CopyRow
            label="Serie / folio"
            value={`${data?.serie ?? ''}${data?.serie && data?.folio ? '-' : ''}${data?.folio ?? ''}`}
            copied={copied === 'serie-folio'}
            onCopy={() => onCopy('serie-folio', `${data?.serie ?? ''}${data?.serie && data?.folio ? '-' : ''}${data?.folio ?? ''}`)}
          />
        ) : null}
        <PlainRow label="Fecha" value={data?.fecha?.slice(0, 10) ?? entry?.fecha?.slice(0, 10) ?? '—'} />
        <PlainRow label="Timbrado" value={data?.fechaTimbrado?.slice(0, 10) ?? '—'} />
        <PlainRow label="Total" value={formatMxn(data?.total ?? entry?.total ?? 0)} bold />
      </View>
    </View>
  );
}

function PartyCard({ title, data, side, copied, onCopy }: {
  title: string;
  data: CfdiDetailData;
  side: 'emisor' | 'receptor';
  copied: string | null;
  onCopy: (label: string, value: string) => void;
}) {
  const rfc = side === 'emisor' ? data.emisorRfc : data.receptorRfc;
  const nombre = side === 'emisor' ? data.emisorNombre : data.receptorNombre;
  const regimen = side === 'emisor' ? data.emisorRegimenFiscal : data.receptorRegimenFiscalReceptor;
  const usoCfdi = side === 'receptor' ? data.receptorUsoCFDI : null;
  const copyKey = side === 'emisor' ? 'rfc-emisor' : 'rfc-receptor';
  return (
    <View className="rounded-2xl border border-border bg-card p-5">
      <Text className="mb-3 text-sm font-bold text-foreground">{title}</Text>
      <CopyRow label="RFC" value={rfc} mono copied={copied === copyKey} onCopy={() => onCopy(copyKey, rfc)} />
      {nombre ? <PlainRow label="Nombre" value={nombre} /> : null}
      {regimen ? <PlainRow label="Régimen fiscal" value={regimen} /> : null}
      {usoCfdi ? <PlainRow label="Uso CFDI" value={usoCfdi} /> : null}
    </View>
  );
}

function FiscalesCard({ data }: { data: CfdiDetailData }) {
  return (
    <View className="rounded-2xl border border-border bg-card p-5">
      <Text className="mb-3 text-sm font-bold text-foreground">Datos fiscales</Text>
      <PlainRow label="Subtotal" value={formatMxn(data.subtotal)} />
      <PlainRow label="Moneda" value={data.moneda} />
      {data.metodoPago ? <PlainRow label="Método de pago" value={data.metodoPago} /> : null}
      {data.formaPago ? <PlainRow label="Forma de pago" value={data.formaPago} /> : null}
      {data.lugarExpedicion ? <PlainRow label="Lugar de expedición" value={data.lugarExpedicion} /> : null}
      <PlainRow label="Versión" value={data.version} />
    </View>
  );
}

function CopyRow({ label, value, mono = false, bold = false, copied, onCopy }: {
  label: string;
  value: string;
  mono?: boolean;
  bold?: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <View className="mb-2.5 flex-row items-center justify-between gap-3">
      <Text variant="muted" className="text-sm">{label}</Text>
      <View className="flex-1 flex-row items-center justify-end gap-2">
        <Text className={`text-right text-sm text-foreground ${mono ? 'font-mono' : ''} ${bold ? 'font-bold' : ''}`} numberOfLines={2}>
          {value}
        </Text>
        <Pressable
          onPress={onCopy}
          accessibilityRole="button"
          accessibilityLabel={`Copiar ${label}`}
          className="rounded-md border border-border bg-background px-2 py-1"
        >
          <Text className="text-xs font-semibold text-primary">{copied ? '✓' : 'Copiar'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function PlainRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <View className="mb-2.5 flex-row justify-between gap-3">
      <Text variant="muted" className="text-sm">{label}</Text>
      <Text className={`flex-1 text-right text-sm text-foreground ${bold ? 'font-bold' : ''}`}>{value}</Text>
    </View>
  );
}

/** Formas de pago (c_FormaPago) más comunes para el REC. */
const FORMAS_PAGO: { clave: string; label: string }[] = [
  { clave: '03', label: 'Transferencia' },
  { clave: '01', label: 'Efectivo' },
  { clave: '02', label: 'Cheque' },
  { clave: '04', label: 'Tarjeta crédito' },
  { clave: '28', label: 'Tarjeta débito' },
];

/**
 * Botón "Registrar pago" (FEP #251 S7): para una factura PPD, pide monto +
 * fecha + forma de pago y POSTea a `/api/registrar-pago` (el endpoint que usa
 * la webapp). El MCP emite el REC (complemento de pago) y devuelve el UUID.
 */
function RegistrarPagoCard({ facturaUuid }: { facturaUuid: string }) {
  const [open, setOpen] = useState(false);
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [forma, setForma] = useState('03');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recUuid, setRecUuid] = useState<string | null>(null);

  const registrar = async () => {
    const m = Number(monto);
    if (!Number.isFinite(m) || m <= 0) {
      setError('Ingresa un monto válido (mayor a 0).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      setError('Fecha inválida (usa YYYY-MM-DD).');
      return;
    }
    setSending(true);
    setError(null);
    setRecUuid(null);
    try {
      const res = await fetchApi('/api/registrar-pago', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          facturaUuid,
          monto: m,
          fechaPago: fecha,
          formaDePagoP: forma,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `registrar pago falló (${res.status})`);
      setRecUuid(data.uuid);
      setOpen(false);
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <View className="rounded-2xl border border-border bg-card p-5">
        {recUuid ? (
          <Text className="text-sm text-foreground">Pago registrado. REC: {recUuid}</Text>
        ) : (
          <Button onPress={() => setOpen(true)} textClassName="text-sm font-semibold">
            Registrar pago
          </Button>
        )}
      </View>
    );
  }

  return (
    <View className="gap-3 rounded-2xl border border-border bg-card p-5">
      <Text className="text-sm font-bold text-foreground">Registrar pago</Text>
      {error ? (
        <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
      ) : null}
      <Input
        value={monto}
        onChangeText={setMonto}
        placeholder="Monto (MXN)"
        keyboardType="decimal-pad"
      />
      <Input
        value={fecha}
        onChangeText={setFecha}
        placeholder="Fecha (YYYY-MM-DD)"
        autoCorrect={false}
      />
      <Text variant="muted" className="text-xs">Forma de pago</Text>
      <View className="flex-row flex-wrap gap-2">
        {FORMAS_PAGO.map((op) => (
          <Pressable
            key={op.clave}
            onPress={() => setForma(op.clave)}
            accessibilityRole="button"
            className={`rounded-lg border px-3 py-2 ${
              forma === op.clave ? 'border-primary bg-accent' : 'border-border bg-card'
            }`}
          >
            <Text
              className={`text-xs font-semibold ${
                forma === op.clave ? 'text-primary' : 'text-foreground'
              }`}
            >
              {op.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View className="flex-row gap-2">
        <Button
          variant="outline"
          className="flex-1"
          textClassName="text-sm font-semibold"
          onPress={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancelar
        </Button>
        <Button
          className="flex-1"
          textClassName="text-sm font-semibold"
          loading={sending}
          onPress={() => void registrar()}
        >
          Confirmar
        </Button>
      </View>
    </View>
  );
}
