import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { ScrollView, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { useProfile } from '@/lib/profile';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';
import { useAutoDownload, type DownloadRunStatus } from '@/lib/autoDownload';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { Badge } from '@/components/ui/badge';

/**
 * Configuración del taxpayer activo (S1/S3) — edita razón social, C.P. y
 * regimen(es) fiscales del contribuyente vinculado. Equivalente a
 * `taxpayer_config_screen.dart` de Flutter (scoped al perfil fiscal del
 * taxpayer, que es lo que vive en el backend agent-only).
 */
export default function ConfiguracionScreen() {
  const router = useRouter();
  const { effectiveRfc: rfcResolved } = useTaxpayer();
  const { catalogos } = useCatalogos();
  const { profile } = useProfile(rfcResolved);
  const {
    settings: autoDownload,
    saveEnabled,
    saveFrequency,
    saving: savingAutoDownload,
    status: downloadStatus,
    running: downloadRunning,
    error: autoDownloadError,
    notice: downloadNotice,
    runNow,
    dismissNotice,
  } = useAutoDownload();
  const autoDownloadEnabled = rfcResolved !== '' && autoDownload.enabledRfcs.includes(rfcResolved);

  const [rfc, setRfc] = useState(rfcResolved);
  const [razonSocial, setRazonSocial] = useState('');
  const [codigoPostal, setCodigoPostal] = useState('');
  const [regimenes, setRegimenes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [seededRfc, setSeededRfc] = useState('');

  // Siembra el form desde el perfil cuando cambia el taxpayer (RFC). Evita
  // re-sembrar cuando el usuario edita el form (el profile no cambia).
  useEffect(() => {
    if (!profile) return;
    const target = (profile.rfc ?? '').toUpperCase();
    if (seededRfc === target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRfc(profile.rfc ?? '');
    setRazonSocial(profile.razonSocial ?? '');
    setCodigoPostal(profile.codigoPostal ?? '');
    setRegimenes(profile.regimenesFiscales?.length ? profile.regimenesFiscales : profile.regimenFiscal ? [profile.regimenFiscal] : []);
    setSeededRfc(target);
  }, [profile, seededRfc]);

  const regimenOptions: ComboboxOption[] = toComboboxOptions(catalogos?.regimenFiscal ?? []);

  const submit = async () => {
    if (!rfc) {
      setError('No hay RFC activo para configurar.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetchApi('/api/taxpayer-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc, razonSocial, codigoPostal, regimenesFiscales: regimenes }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? 'no se pudo guardar');
      }
      setSaved(true);
    } catch (e) {
      setError(`No se pudo guardar: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))} />
        </HeaderLeft>
        <HeaderTitle>Configuración</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-2xl px-6 py-6">
        <Text className="mb-1 text-base font-semibold text-foreground">Perfil fiscal</Text>
        <Text variant="muted" className="mb-4 text-sm leading-relaxed">
          Datos del contribuyente vinculado. Se guardan con &ldquo;Guardar cambios&rdquo;.
        </Text>

        {profile ? (
          <View className="relative z-10 gap-4 rounded-2xl border border-border bg-card p-5">
            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">RFC</Text>
              <Text className="rounded-md border border-border bg-muted/40 px-3 py-2.5 text-sm text-foreground">{rfc}</Text>
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Razón social / nombre</Text>
              <Input value={razonSocial} onChangeText={setRazonSocial} placeholder="Razón social" autoCapitalize="words" autoCorrect={false} />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Código postal</Text>
              <Input value={codigoPostal} onChangeText={(t) => setCodigoPostal(t.replace(/\D/g, ''))} placeholder="C.P. (5 dígitos)" keyboardType="number-pad" maxLength={5} />
            </View>

            {/* z-index: el dropdown flota sobre el botón "Guardar cambios" siguiente. */}
            <View className="relative z-10">
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Régimen(es) fiscal(es)</Text>
              <Combobox
                options={regimenOptions}
                multiple
                selectedValues={regimenes}
                onSelectedValuesChange={setRegimenes}
                placeholder="Selecciona tu régimen"
                searchPlaceholder="Buscar régimen..."
                emptyText="Sin resultados"
              />
            </View>

            <Button onPress={submit} loading={saving} textClassName="font-semibold">
              Guardar cambios
            </Button>

            {saved ? (
              <Text variant="small" className="rounded-lg bg-secondary p-3 text-foreground">Cambios guardados ✓</Text>
            ) : null}
          </View>
        ) : (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No hay un taxpayer vinculado con el RFC {rfc || 'activo'}.
          </Text>
        )}

        {error ? (
          <Text variant="small" className="mt-4 rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : null}

        {/* Auto-descarga */}
        <View className="mt-6 gap-3 rounded-2xl border border-border bg-card p-5">
          <View className="flex-row items-center justify-between gap-4">
            <View className="flex-1">
              <Text className="text-sm font-semibold text-foreground">Descarga automática</Text>
              <Text variant="muted" className="mt-0.5 text-xs leading-relaxed">
                Descarga tus CFDI del SAT en segundo plano, para tenerlos listos localmente.
              </Text>
            </View>
            <Pressable
              onPress={() => saveEnabled(rfcResolved, !autoDownloadEnabled)}
              disabled={savingAutoDownload}
              accessibilityRole="switch"
              accessibilityState={{ checked: autoDownloadEnabled }}
              className={`h-7 w-12 rounded-full p-1 ${autoDownloadEnabled ? 'bg-primary' : 'bg-muted'}`}
            >
              <View className={`h-5 w-5 rounded-full bg-background ${autoDownloadEnabled ? 'ml-auto' : ''}`} />
            </Pressable>
          </View>
          {autoDownloadEnabled ? (
            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Frecuencia (horas)</Text>
              <Input
                value={String(autoDownload.frequencyHours)}
                onChangeText={(t) => {
                  const n = Number(t.replace(/\D/g, ''));
                  if (n > 0) saveFrequency(n);
                }}
                placeholder="24"
                keyboardType="number-pad"
              />
            </View>
          ) : null}

          {/* Descarga inmediata (issue #257): dispara una corrida y avisa al terminar. */}
          <Button
            onPress={() => runNow(rfcResolved)}
            loading={downloadRunning}
            disabled={rfcResolved === ''}
          >
            Descargar ahora
          </Button>

          {autoDownloadError ? (
            <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
              {autoDownloadError}
            </Text>
          ) : null}

          {downloadNotice ? (
            <View className="flex-row items-center justify-between gap-3 rounded-lg bg-secondary p-3">
              <Pressable
                onPress={() =>
                  downloadNotice.status === 'completed'
                    ? router.push({ pathname: '/facturas', params: { nuevas: downloadNotice.requestKey } })
                    : undefined
                }
                disabled={downloadNotice.status !== 'completed'}
                className="flex-1"
                accessibilityRole="button"
              >
                <Text variant="small" className="text-foreground">
                  {downloadNotice.status === 'completed'
                    ? `Se descargaron ${downloadNotice.itemCount} facturas ✓ · Ver nuevas`
                    : 'La descarga falló. Revisá el historial.'}
                </Text>
              </Pressable>
              <Pressable onPress={dismissNotice} accessibilityRole="button">
                <Text variant="small" className="text-muted-foreground">Descartar</Text>
              </Pressable>
            </View>
          ) : null}

          {downloadStatus && downloadStatus.history.length > 0 ? (
            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Últimas descargas</Text>
              {downloadStatus.history.map((run) => (
                <View
                  key={run.jobId}
                  className="mb-2 flex-row items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <Text variant="muted" className="text-xs">
                    {run.finishedAt
                      ? new Date(run.finishedAt).toLocaleString('es-MX')
                      : 'En curso…'}
                  </Text>
                  <View className="flex-row items-center gap-2">
                    <Text className="text-xs font-semibold text-foreground">
                      {run.itemCount} facturas
                    </Text>
                    <Badge variant={runBadgeVariant(run.status)} textClassName="text-xs">
                      {runStatusLabel(run.status)}
                    </Badge>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* Accesos secundarios */}
        <View className="mt-6 gap-2">
          <NavRow label="Identidad fiscal (e-firma / CSD)" onPress={() => router.push('/identidad')} />
          <NavRow label="Notificaciones" onPress={() => router.push('/notificaciones')} />
        </View>
      </View>
    </ScrollView>
  );
}

function NavRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className="rounded-xl border border-border bg-card px-4 py-3"
      accessibilityRole="button"
    >
      <Text className="text-sm font-semibold text-foreground">{label} →</Text>
    </Pressable>
  );
}

function runStatusLabel(status: DownloadRunStatus): string {
  switch (status) {
    case 'completed':
      return 'Completada';
    case 'failed':
      return 'Falló';
    case 'running':
      return 'En curso';
  }
}

function runBadgeVariant(status: DownloadRunStatus): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'completed':
      return 'secondary';
    case 'failed':
      return 'destructive';
    case 'running':
      return 'outline';
    default:
      return 'outline';
  }
}
