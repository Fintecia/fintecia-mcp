import { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import SearchableSelect from '@/components/SearchableSelect';
import { useCatalogos } from '@/lib/catalogos';

// RFC: 13 caracteres (persona física) o 12 (persona moral), alfanumérico.
const RFC_PF_RE = /^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/;
const RFC_PM_RE = /^[A-ZÑ&]{3}\d{6}[A-Z0-9]{3}$/;
// Código postal: exactamente 5 dígitos.
const CP_RE = /^\d{5}$/;

function isValidRfc(rfc: string): boolean {
  return RFC_PF_RE.test(rfc) || RFC_PM_RE.test(rfc);
}

interface Capturado {
  rfc: string;
  razonSocial: string;
  codigoPostal: string;
  regimen: string;
}

/**
 * Onboarding del receptor (web/mobile puro): captura RFC + razón social +
 * C.P. + régimen fiscal. Sin e-firma ni CSD. Esta tarea solo recolecta y
 * valida client-side; la persistencia en el backend es follow-up.
 */
export default function ReceptorOnboardScreen() {
  const router = useRouter();
  const { catalogos } = useCatalogos();
  const [rfc, setRfc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [codigoPostal, setCodigoPostal] = useState('');
  const [regimen, setRegimen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Capturado | null>(null);
  const [saving, setSaving] = useState(false);

  // Régimen fiscal de Persona Física (subconjunto del catálogo completo).
  const regimenPf = (catalogos?.regimenFiscal ?? []).filter((o) =>
    (catalogos?.regimenFiscalPf ?? []).includes(o.clave),
  );

  const submit = async () => {
    const rfcNorm = rfc.trim().toUpperCase();
    const razonNorm = razonSocial.trim();
    const cpNorm = codigoPostal.trim();

    if (/\s/.test(rfcNorm)) {
      setError('El RFC no puede contener espacios.');
      return;
    }
    if (!isValidRfc(rfcNorm)) {
      setError('RFC inválido: 13 caracteres (persona física) o 12 (persona moral).');
      return;
    }
    if (!razonNorm) {
      setError('Ingresa la razón social.');
      return;
    }
    if (!CP_RE.test(cpNorm)) {
      setError('El código postal debe tener 5 dígitos.');
      return;
    }
    if (!regimen) {
      setError('Selecciona el régimen fiscal.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const res = await fetch('/api/taxpayer-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          rfc: rfcNorm,
          razonSocial: razonNorm,
          regimenFiscal: regimen,
          codigoPostal: cpNorm,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ? `No se pudo guardar: ${data.error}` : 'No se pudo guardar el perfil.');
        return;
      }
      setDone({ rfc: rfcNorm, razonSocial: razonNorm, codigoPostal: cpNorm, regimen });
    } catch {
      setError('Error de conexión al guardar el perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-[#F6F8FC]"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full max-w-[440px] rounded-2xl border border-[#E5E7EB] bg-white p-8 shadow-lg">
        <View className="mb-4 h-10 w-10 items-center justify-center rounded-[10px] bg-[#0B57D0]">
          <Text className="text-lg font-extrabold text-white">F</Text>
        </View>

        <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">
          Perfil fiscal
        </Text>
        <Text className="mt-1.5 mb-4 text-sm leading-relaxed text-[#6B7280]">
          Completa tu perfil fiscal para usar Fintecia. No necesitas e-firma ni CSD.
        </Text>

        {done ? (
          <View className="gap-4">
            <View className="rounded-lg bg-[#EAF6EE] p-3">
              <Text className="text-sm font-semibold text-[#1B873B]">
                Perfil capturado ✓
              </Text>
            </View>

            <View className="gap-1 rounded-xl border border-[#E5E7EB] bg-[#F6F8FC] p-4">
              <Text className="text-sm text-[#1F2937]">
                <Text className="font-semibold">RFC:</Text> {done.rfc}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                <Text className="font-semibold">Razón social:</Text> {done.razonSocial}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                <Text className="font-semibold">C.P.:</Text> {done.codigoPostal}
              </Text>
              <Text className="text-sm text-[#1F2937]">
                <Text className="font-semibold">Régimen:</Text>{' '}
                {catalogos?.regimenFiscal.find((o) => o.clave === done.regimen)?.descripcion ?? done.regimen}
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
            <View>
              <Text className="mb-1.5 text-sm font-semibold text-[#1F2937]">RFC</Text>
              <TextInput
                value={rfc}
                onChangeText={(t) => setRfc(t.toUpperCase())}
                placeholder="Ej. AAA010101AAA"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={13}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-[#1F2937]">Razón social</Text>
              <TextInput
                value={razonSocial}
                onChangeText={setRazonSocial}
                placeholder="Razón social"
                autoCapitalize="words"
                autoCorrect={false}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-[#1F2937]">Código postal</Text>
              <TextInput
                value={codigoPostal}
                onChangeText={(t) => setCodigoPostal(t.replace(/\D/g, ''))}
                placeholder="C.P. (5 dígitos)"
                keyboardType="number-pad"
                maxLength={5}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#1F2937]"
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-[#1F2937]">Régimen fiscal</Text>
              <SearchableSelect
                options={regimenPf}
                value={regimen ?? ''}
                onChange={setRegimen}
                placeholder="Selecciona el régimen fiscal"
              />
            </View>

            <Pressable
              onPress={submit}
              disabled={saving}
              className={`mt-1 items-center rounded-[10px] py-3 active:bg-[#0842A0] ${
                saving ? 'bg-[#A8C3E8]' : 'bg-[#0B57D0]'
              }`}
            >
              <Text className="text-[15px] font-semibold text-white">
                {saving ? 'Guardando…' : 'Guardar perfil'}
              </Text>
            </Pressable>

            {error ? (
              <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{error}</Text>
            ) : null}
          </View>
        )}

        <Text className="mt-4 text-xs leading-relaxed text-[#6B7280]">
          Solo necesitas tu perfil fiscal (RFC, razón social, C.P. y régimen); sin e-firma ni
          CSD.
        </Text>
      </View>
    </ScrollView>
  );
}
