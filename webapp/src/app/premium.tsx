import { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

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
      const res = await fetch('/api/premium-unlock', {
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
    <View className="flex-1 items-center justify-center bg-[#F6F8FC] px-6">
      <View className="w-full max-w-[440px] rounded-2xl border border-[#E5E7EB] bg-white p-8 shadow-lg">
        <View className="mb-4 h-10 w-10 items-center justify-center rounded-[10px] bg-[#0B57D0]">
          <Text className="text-lg font-extrabold text-white">F</Text>
        </View>

        <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">
          Desbloquear premium
        </Text>
        <Text className="mt-1.5 mb-4 text-sm leading-relaxed text-[#6B7280]">
          Firmamos un reto con tu e-firma local para comprobar que es tuya. Tu llave nunca sale
          de esta máquina.
        </Text>

        {done ? (
          <View className="gap-4">
            <View className="rounded-lg bg-[#EAF6EE] p-3">
              <Text className="text-sm font-semibold text-[#1B873B]">
                Premium activado ✓ · RFC {done}
              </Text>
            </View>
            <Pressable
              onPress={() => router.replace('/')}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              <Text className="text-[15px] font-semibold text-white">Continuar</Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-3">
            <TextInput
              value={rfc}
              onChangeText={(t) => setRfc(t.toUpperCase())}
              placeholder="RFC de tu e-firma"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={13}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
            />

            <Pressable
              onPress={unlock}
              disabled={loading}
              className="mt-1 flex-row items-center justify-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="text-[15px] font-semibold text-white">
                  Firmar y activar premium
                </Text>
              )}
            </Pressable>

            {error ? (
              <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
            ) : null}
          </View>
        )}

        <Text className="mt-4 text-xs leading-relaxed text-[#6B7280]">
          Premium incluye el auto-track (descarga automática de tus CFDI) y el cálculo anual de
          deducciones.
        </Text>
      </View>
    </View>
  );
}
