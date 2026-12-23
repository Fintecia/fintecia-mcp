import { ScrollView, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Text } from '@/components/ui/text';
import { Badge } from '@/components/ui/badge';
import { useNotifications } from '@/lib/notifications';

/**
 * Notificaciones (S7) — expiración de e-firma/CSD + estado de procesos
 * automáticos (auto-descarga / última sincronización). Solo lectura.
 */
export default function NotificacionesScreen() {
  const router = useRouter();
  const { data, loading, error } = useNotifications();

  const expiring = (data?.credenciales ?? []).filter((c) => c.expired || c.expiringSoon);

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))} />
        </HeaderLeft>
        <HeaderTitle>Notificaciones</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-2xl px-6 py-6">
        {loading ? (
          <Text variant="muted" className="mt-8 text-center text-sm">Cargando…</Text>
        ) : error ? (
          <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : (
          <View className="gap-6">
            {/* Credenciales que expiran */}
            <View>
              <Text className="mb-3 text-sm font-bold text-foreground">Credenciales</Text>
              {expiring.length === 0 ? (
                <Text variant="muted" className="text-sm">Ninguna credencial próxima a vencer. ✓</Text>
              ) : (
                <View className="gap-2">
                  {expiring.map((c) => (
                    <View key={`${c.rfc}-${c.tipo}`} className="rounded-xl border border-border bg-card p-4">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-sm font-semibold text-foreground">
                          {c.tipo === 'fiel' ? 'e-firma' : 'CSD'} · {c.rfc}
                        </Text>
                        <Badge variant={c.expired ? 'destructive' : 'secondary'} textClassName="text-xs">
                          {c.expired ? 'Vencida' : 'Por vencer'}
                        </Badge>
                      </View>
                      {c.validTo ? (
                        <Text variant="muted" className="mt-1 text-xs">
                          Vence el {new Date(c.validTo).toLocaleDateString('es-MX')}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Procesos automáticos */}
            <View>
              <Text className="mb-3 text-sm font-bold text-foreground">Procesos automáticos</Text>
              <View className="rounded-xl border border-border bg-card p-4">
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm font-semibold text-foreground">Auto-descarga de CFDI</Text>
                  <Badge variant={(data?.autoDownload.enabledRfcs.length ?? 0) > 0 ? 'default' : 'outline'} textClassName="text-xs">
                    {(data?.autoDownload.enabledRfcs.length ?? 0) > 0 ? 'Activa' : 'Inactiva'}
                  </Badge>
                </View>
                <Text variant="muted" className="mt-1 text-xs">
                  {(data?.autoDownload.enabledRfcs.length ?? 0) > 0
                    ? `Descarga automática cada ${data?.autoDownload.frequencyHours ?? 24} h para ${data?.autoDownload.enabledRfcs.length ?? 0} contribuyente(s).`
                    : 'Actívala para que tus CFDI se descarguen solos.'}
                </Text>
                {data?.lastSyncAt ? (
                  <Text variant="muted" className="mt-1 text-xs">
                    Última sincronización: {new Date(data.lastSyncAt).toLocaleString('es-MX')}
                  </Text>
                ) : null}
              </View>

              {/* Estado de la descarga (issue #257): en curso / última corrida. */}
              {data?.downloadStatus ? (
                <View className="rounded-xl border border-border bg-card p-4">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-semibold text-foreground">Última descarga</Text>
                    {data.downloadStatus.state === 'running' ? (
                      <Badge variant="outline" textClassName="text-xs">
                        {data.downloadStatus.runningPhase === 'upload' ? 'Procesando' : 'Descargando'}
                      </Badge>
                    ) : null}
                  </View>
                  {data.downloadStatus.state === 'running' ? (
                    <Text variant="muted" className="mt-1 text-xs">
                      {data.downloadStatus.runningPhase === 'upload'
                        ? 'Se está procesando una descarga…'
                        : 'Se está corriendo una descarga…'}
                    </Text>
                  ) : data.downloadStatus.lastRun ? (
                    data.downloadStatus.lastRun.status === 'completed' ? (
                      <Pressable
                        onPress={() =>
                          router.push({ pathname: '/facturas', params: { nuevas: data.downloadStatus?.lastRun?.requestKey ?? '' } })
                        }
                        accessibilityRole="button"
                      >
                        <Text variant="muted" className="mt-1 text-xs">
                          Se descargaron {data.downloadStatus.lastRun.itemCount} facturas ·{' '}
                          {new Date(data.downloadStatus.lastRun.finishedAt ?? '').toLocaleString('es-MX')} · Ver nuevas
                        </Text>
                      </Pressable>
                    ) : (
                      <Text variant="muted" className="mt-1 text-xs">
                        La última descarga falló{data.downloadStatus.lastRun.error ? `: ${data.downloadStatus.lastRun.error}` : '.'}
                      </Text>
                    )
                  ) : (
                    <Text variant="muted" className="mt-1 text-xs">
                      Todavía no hay descargas en esta máquina.
                    </Text>
                  )}
                </View>
              ) : null}
            </View>

            <Pressable
              onPress={() => router.push('/identidad')}
              className="rounded-xl border border-border bg-card p-4"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-foreground">Gestionar identidad fiscal →</Text>
              <Text variant="muted" className="mt-1 text-xs">
                Renovar o re-ingresar contraseñas de tus credenciales.
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
