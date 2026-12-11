import { useState } from 'react';
import { View, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Combobox } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useCatalogos, toComboboxOptions } from '@/lib/catalogos';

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
  const regimenPfOptions = toComboboxOptions(regimenPf);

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
      className="flex-1 bg-background"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-8">
        <View className="mb-4 h-10 w-10 items-center justify-center rounded-xl bg-primary">
          <Text className="text-lg font-bold text-primary-foreground">F</Text>
        </View>

        <Text variant="h3">Perfil fiscal</Text>
        <Text variant="muted" className="mb-4 mt-1.5 leading-relaxed">
          Completa tu perfil fiscal para usar Fintecia. No necesitas e-firma ni CSD.
        </Text>

        {done ? (
          <View className="gap-4">
            <View className="rounded-lg bg-secondary p-3">
              <Text className="text-sm font-semibold text-foreground">Perfil capturado ✓</Text>
            </View>

            <View className="gap-1 rounded-xl border border-border bg-muted/50 p-4">
              <Text className="text-sm text-foreground">
                <Text className="font-semibold">RFC:</Text> {done.rfc}
              </Text>
              <Text className="text-sm text-foreground">
                <Text className="font-semibold">Razón social:</Text> {done.razonSocial}
              </Text>
              <Text className="text-sm text-foreground">
                <Text className="font-semibold">C.P.:</Text> {done.codigoPostal}
              </Text>
              <Text className="text-sm text-foreground">
                <Text className="font-semibold">Régimen:</Text>{' '}
                {catalogos?.regimenFiscal.find((o) => o.clave === done.regimen)?.descripcion ?? done.regimen}
              </Text>
            </View>

            <Button onPress={() => router.replace('/')} textClassName="font-semibold">Continuar</Button>
          </View>
        ) : (
          <View className="gap-3">
            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">RFC</Text>
              <Input
                value={rfc}
                onChangeText={(t) => setRfc(t.toUpperCase())}
                placeholder="Ej. AAA010101AAA"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={13}
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Razón social</Text>
              <Input
                value={razonSocial}
                onChangeText={setRazonSocial}
                placeholder="Razón social"
                autoCapitalize="words"
                autoCorrect={false}
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Código postal</Text>
              <Input
                value={codigoPostal}
                onChangeText={(t) => setCodigoPostal(t.replace(/\D/g, ''))}
                placeholder="C.P. (5 dígitos)"
                keyboardType="number-pad"
                maxLength={5}
              />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Régimen fiscal</Text>
              <Combobox
                options={regimenPfOptions}
                value={regimen ?? ''}
                onValueChange={setRegimen}
                placeholder="Selecciona el régimen fiscal"
                searchPlaceholder="Buscar régimen..."
              />
            </View>

            <Button onPress={submit} loading={saving} className="mt-1" textClassName="font-semibold">
              {saving ? 'Guardando…' : 'Guardar perfil'}
            </Button>

            {error ? (
              <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
                {error}
              </Text>
            ) : null}
          </View>
        )}

        <Text variant="muted" className="mt-4 text-xs leading-relaxed">
          Solo necesitas tu perfil fiscal (RFC, razón social, C.P. y régimen); sin e-firma ni CSD.
        </Text>
      </View>
    </ScrollView>
  );
}
