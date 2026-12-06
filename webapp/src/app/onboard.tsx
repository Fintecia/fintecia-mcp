import { useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';

/**
 * Identidad Fiscal — carga de credenciales (e-firma FIEL + CSD) → POST /fiel al
 * MCP (same-origin). La e-firma autentica ante el SAT (descarga); el CSD firma
 * las facturas (emisión). La contraseña va directo al MCP (loopback), nunca a la
 * nube; el MCP la guarda solo en el keyring del sistema.
 */
export default function OnboardScreen() {
  const router = useRouter();
  const [tipo, setTipo] = useState<'fiel' | 'csd'>('fiel');
  const [cerB64, setCerB64] = useState<string | null>(null);
  const [cerName, setCerName] = useState<string | null>(null);
  const [keyB64, setKeyB64] = useState<string | null>(null);
  const [keyName, setKeyName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const pickFile = async (kind: 'cer' | 'key') => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        base64: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const b64 = asset.base64 ?? null;
      if (kind === 'cer') {
        setCerB64(b64);
        setCerName(asset.name);
      } else {
        setKeyB64(b64);
        setKeyName(asset.name);
      }
      setError(null);
    } catch (e) {
      setError(`No se pudo leer el archivo: ${String(e)}`);
    }
  };

  const submit = async () => {
    if (!cerB64 || !keyB64 || !password) {
      setError('Faltan el certificado, la llave o la contraseña.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/fiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cerB64, keyB64, password, tipo }),
      });
      const body = (await res.json()) as { ok?: boolean; rfc?: string; error?: string };
      if (!body.ok) {
        throw new Error(body.error ?? 'no se pudo validar');
      }
      setDone(body.rfc ?? null);
    } catch (e) {
      setError(`No se pudo validar: ${(e as Error).message}`);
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
          Identidad Fiscal
        </Text>
        <Text className="mt-1.5 mb-4 text-sm leading-relaxed text-[#6B7280]">
          Cargá tus credenciales fiscales. La e-firma descarga tus CFDI; el CSD firma tus facturas.
        </Text>

        <View className="mb-5 flex-row rounded-[10px] border border-[#E5E7EB] p-1">
          {(['fiel', 'csd'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => {
                setTipo(t);
                setCerB64(null);
                setCerName(null);
                setKeyB64(null);
                setKeyName(null);
                setDone(null);
              }}
              className={`flex-1 items-center rounded-lg py-2 ${
                tipo === t ? 'bg-[#0B57D0]' : 'bg-transparent'
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  tipo === t ? 'text-white' : 'text-[#6B7280]'
                }`}
              >
                {t === 'fiel' ? 'e-firma (FIEL)' : 'CSD (firmar)'}
              </Text>
            </Pressable>
          ))}
        </View>

        {done ? (
          <View className="gap-4">
            <Text className="rounded-lg bg-[#EAF6EE] p-3 text-sm text-[#1B873B]">
              {tipo === 'csd' ? 'CSD' : 'e-firma'} válida · RFC {done}. Ya podés usarla.
            </Text>
            <Pressable
              onPress={() => router.replace({ pathname: '/clients', params: { rfc: done } })}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              <Text className="text-[15px] font-semibold text-white">Continuar</Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-3">
            <Pressable
              onPress={() => pickFile('cer')}
              className="rounded-[10px] border border-[#E5E7EB] bg-white py-3 active:bg-[#F3F6FC]"
            >
              <Text className="text-center text-sm font-semibold text-[#1F2937]">
                {cerName ? `Certificado: ${cerName}` : 'Subir certificado (.cer)'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => pickFile('key')}
              className="rounded-[10px] border border-[#E5E7EB] bg-white py-3 active:bg-[#F3F6FC]"
            >
              <Text className="text-center text-sm font-semibold text-[#1F2937]">
                {keyName ? `Llave: ${keyName}` : 'Subir llave privada (.key)'}
              </Text>
            </Pressable>

            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Contraseña de la llave"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
            />

            <Pressable
              onPress={submit}
              disabled={loading}
              className="mt-1 flex-row items-center justify-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="text-[15px] font-semibold text-white">Guardar e-firma</Text>
              )}
            </Pressable>

            {error ? (
              <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
            ) : null}
          </View>
        )}

        <Text className="mt-4 text-xs leading-relaxed text-[#6B7280]">
          La contraseña se guarda solo en el keyring del sistema para firmar. Nunca se sube ni
          sale de esta máquina.
        </Text>
      </View>
    </View>
  );
}
