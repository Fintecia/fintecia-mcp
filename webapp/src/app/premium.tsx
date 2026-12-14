import { useState } from 'react';
import { fetchApi } from '@/lib/api';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from '@/components/ui/header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';

/**
 * Desbloquear premium (FEP #204, T7/S6): challenge de e-firma.
 *
 * El usuario ingresa el RFC de su e-firma local y el MCP (loopback) firma el
 * nonce con la `.key`; el backend verifica contra el `.cer` y otorga premium.
 * La `.key` nunca sale de la máquina — la webapp solo hace `POST /api/premium-unlock`
 * (same-origin, el MCP orquesta el reto → firma → verificación).
 */
export default function PremiumScreen() {
  const router = useRouter();
  const { rfc: rfcParam } = useLocalSearchParams<{ rfc?: string }>();
  const [rfc, setRfc] = useState(rfcParam ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const unlock = async () => {
    const rfcNorm = rfc.trim().toUpperCase();
    if (!/^[A-ZÑ&0-9]{12,13}$/.test(rfcNorm)) {
      setError('RFC inválido: 12 caracteres (persona moral) o 13 (persona física).');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/api/premium-unlock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc: rfcNorm }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        premium?: boolean;
        rfc?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? 'no se pudo desbloquear');
      }
      setDone(data.rfc ?? rfcNorm);
    } catch (e) {
      setError(`No se pudo desbloquear: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton label="←" onPress={() => (router.canGoBack() ? router.back() : router.replace("/dashboard"))} />
        </HeaderLeft>
        <HeaderTitle>Premium</HeaderTitle>
      </Header>
      <View className="flex-1 items-center justify-center px-6">
        <View className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-8">
          <Text variant="h3">Desbloquear premium</Text>
          <Text variant="muted" className="mb-4 mt-1.5 leading-relaxed">
            Firmamos un reto con tu e-firma local para comprobar que es tuya. Tu llave nunca sale
            de esta máquina.
          </Text>

          {done ? (
            <View className="gap-4">
              <View className="rounded-lg bg-secondary p-3">
                <Text className="text-sm font-semibold text-foreground">
                  Premium activado ✓ · RFC {done}
                </Text>
              </View>
              <Button onPress={() => router.replace('/dashboard')} textClassName="text-[15px] font-semibold">
                Continuar
              </Button>
            </View>
          ) : (
            <View className="gap-3">
              <Input
                value={rfc}
                onChangeText={(t) => setRfc(t.toUpperCase())}
                placeholder="RFC de tu e-firma"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={13}
              />

              <Button
                onPress={unlock}
                loading={loading}
                textClassName="text-[15px] font-semibold"
                className="mt-1"
              >
                Firmar y activar premium
              </Button>

              {error ? (
                <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
                  {error}
                </Text>
              ) : null}
            </View>
          )}

          <Text variant="muted" className="mt-4 text-xs leading-relaxed">
            Premium incluye el auto-track (descarga automática de tus CFDI) y el cálculo anual de
            deducciones.
          </Text>
        </View>
      </View>
    </View>
  );
}
