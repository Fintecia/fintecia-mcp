import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/api";
import { View, Pressable, ActivityIndicator, ScrollView } from "react-native";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { Header, HeaderLeft, HeaderBackButton } from "@/components/ui/header";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useCatalogos, toComboboxOptions } from "@/lib/catalogos";
import { isLocalOrigin } from "@/lib/env";
import * as DocumentPicker from "expo-document-picker";

// Tipos aceptados por campo (igual que el onboarding previo). `.cer`/`.crt`/`.pem`
// son certificados; `.key`/`.pem` son llaves privadas.
const CERT_TYPES = ['.cer', '.crt', '.pem', 'application/x-x509-ca-cert', 'application/pkix-cert', 'application/x-pem-file'];
const KEY_TYPES = ['.key', '.pem', 'application/x-pem-file', 'application/pkcs8'];

function toRawBase64(b64: string): string {
  const idx = b64.indexOf(',');
  return idx >= 0 ? b64.slice(idx + 1) : b64;
}

/** Input de contraseña con toggle de visibilidad (ojo). */
function PasswordField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <View className="relative justify-center">
      <Input
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        className="w-full pr-11"
      />
      <Pressable
        onPress={() => setShow((s) => !s)}
        accessibilityLabel={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        className="absolute right-0 top-0 h-full items-center justify-center px-3"
      >
        <Text className="text-sm text-muted-foreground">{show ? '👁' : '🙈'}</Text>
      </Pressable>
    </View>
  );
}

interface EfirmaItem {
  rfc: string;
  razonSocial: string | null;
  validTo: string | null;
  hasPassword: boolean;
}

/**
 * Onboarding fusionado (S1) — una sola identidad fiscal: e-firma (FIEL,
 * obligatoria) → perfil fiscal (C.P. + régimen(es)) → CSD (opcional).
 *
 * Reemplaza `onboard.tsx` (credenciales) + `receptor-onboard.tsx` (perfil).
 * La gestión de credenciales vive ahora en `identidad.tsx`.
 *
 * Flujo:
 *  1. Si ya hay taxpayers vinculados → redirige al dashboard (membresía, no
 *     keychain).
 *  2. Sin taxpayer → CTA "Comenzar".
 *  3. Elegir una e-firma ya configurada en la máquina (keychain) o subir una
 *     nueva → el MCP devuelve RFC + razón social (prellenan).
 *  4. Completar C.P. + régimen(es) → POST /api/taxpayer-link.
 *  5. CSD opcional ("¿Vas a facturar?") → subir CSD o saltar.
 *  6. → dashboard.
 */
export default function OnboardScreen() {
  const router = useRouter();
  // `nuevo=1` fuerza el modo de alta (agregar otro contribuyente) aunque ya
  // existan e-firmas: salta el redirect al dashboard y va directo al CTA.
  const { nuevo } = useLocalSearchParams<{ nuevo?: string }>();
  const forceAdd = nuevo === '1';
  const { catalogos } = useCatalogos();

  const [step, setStep] = useState<'intro' | 'fiel' | 'perfil' | 'csd'>('intro');
  const [loading, setLoading] = useState(!forceAdd);

  // e-firma (FIEL)
  const [cerB64, setCerB64] = useState<string | null>(null);
  const [cerName, setCerName] = useState<string | null>(null);
  const [keyB64, setKeyB64] = useState<string | null>(null);
  const [keyName, setKeyName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Identidad extraída del cert
  const [rfc, setRfc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');

  // Perfil fiscal
  const [codigoPostal, setCodigoPostal] = useState('');
  const [regimenes, setRegimenes] = useState<string[]>([]);

  // CSD (opcional)
  const [csdCerB64, setCsdCerB64] = useState<string | null>(null);
  const [csdCerName, setCsdCerName] = useState<string | null>(null);
  const [csdKeyB64, setCsdKeyB64] = useState<string | null>(null);
  const [csdKeyName, setCsdKeyName] = useState<string | null>(null);
  const [csdPassword, setCsdPassword] = useState('');

  // E-firmas ya configuradas en el keychain (para reusar, no re-subir).
  const [efirmas, setEfirmas] = useState<EfirmaItem[]>([]);
  const [efirmasLoading, setEfirmasLoading] = useState(false);

  // Arranque: si ya hay taxpayers VINCULADOS (backend) y NO es alta forzada,
  // ir directo al dashboard. Antes usaba /efirmas (keychain), que confundía una
  // e-firma local (credencial) con un taxpayer vinculado: en un backend limpio
  // (emulador) había e-firma pero no taxpayer → la URL quedaba con un RFC
  // huérfano. La membresía real sale de /api/profile (createdBy/memberIds).
  useEffect(() => {
    if (forceAdd) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi('/api/profile', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (!res.ok) throw new Error(`profile ${res.status}`);
        const body = (await res.json()) as { taxpayers?: { rfc?: string | null }[] };
        const list = body.taxpayers ?? [];
        if (cancelled) return;
        const firstRfc = list.find((t) => t.rfc)?.rfc ?? null;
        if (firstRfc) {
          router.replace({ pathname: '/dashboard', params: { rfc: firstRfc } });
        } else {
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, forceAdd]);

  // Carga las e-firmas del keychain al entrar al paso FIEL (para reusarlas).
  useEffect(() => {
    if (step !== 'fiel') return;
    let cancelled = false;
    (async () => {
      setEfirmasLoading(true);
      try {
        const res = await fetchApi('/efirmas');
        const body = (await res.json()) as { efirmas?: EfirmaItem[] };
        if (!cancelled) setEfirmas(body.efirmas ?? []);
      } catch {
        if (!cancelled) setEfirmas([]);
      } finally {
        if (!cancelled) setEfirmasLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step]);

  const pickExistingEfirma = (e: EfirmaItem) => {
    setRfc(e.rfc);
    setRazonSocial(e.razonSocial ?? '');
    setStep('perfil');
  };

  const pickFile = async (kind: 'cer' | 'key', csd: boolean) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: kind === 'cer' ? CERT_TYPES : KEY_TYPES,
        base64: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const b64 = asset.base64 ? toRawBase64(asset.base64) : null;
      if (kind === 'cer') {
        if (csd) { setCsdCerB64(b64); setCsdCerName(asset.name); } else { setCerB64(b64); setCerName(asset.name); }
      } else {
        if (csd) { setCsdKeyB64(b64); setCsdKeyName(asset.name); } else { setKeyB64(b64); setKeyName(asset.name); }
      }
      setError(null);
    } catch (e) {
      setError(`No se pudo leer el archivo: ${String(e)}`);
    }
  };

  const submitFiel = async () => {
    if (!cerB64 || !keyB64) {
      setError('Faltan el certificado o la llave.');
      return;
    }
    if (!isLocalOrigin() && !password) {
      setError('Falta la contraseña.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchApi('/fiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cerB64, keyB64, password, tipo: 'fiel' }),
      });
      const body = (await res.json()) as { ok?: boolean; rfc?: string; razonSocial?: string | null; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo validar');
      // Prefill identidad desde el cert.
      setRfc(body.rfc ?? '');
      setRazonSocial(body.razonSocial ?? '');
      setStep('perfil');
    } catch (e) {
      setError(`No se pudo validar: ${(e as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const submitPerfil = async () => {
    if (!rfc) {
      setError('No se pudo extraer el RFC del certificado.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchApi('/api/taxpayer-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          rfc,
          razonSocial,
          codigoPostal,
          regimenesFiscales: regimenes,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? 'no se pudo guardar el perfil');
      }
      setStep('csd');
    } catch (e) {
      setError(`No se pudo guardar el perfil: ${(e as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const submitCsd = async () => {
    if (!csdCerB64 || !csdKeyB64) {
      setError('Faltan el certificado o la llave del CSD.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchApi('/fiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cerB64: csdCerB64, keyB64: csdKeyB64, password: csdPassword, tipo: 'csd' }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo validar el CSD');
      router.replace({ pathname: '/dashboard', params: { rfc } });
    } catch (e) {
      setError(`No se pudo validar el CSD: ${(e as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const skipCsd = () => router.replace({ pathname: '/dashboard', params: { rfc } });

  const regimenOptions: ComboboxOption[] = toComboboxOptions(catalogos?.regimenFiscal ?? []);

  // Cancelar el alta y volver al dashboard (solo en modo "Agregar contribuyente").
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/dashboard');
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color="#0B57D0" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      {forceAdd ? (
        <Header variant="transparent">
          <HeaderLeft>
            <HeaderBackButton onPress={goBack} />
          </HeaderLeft>
        </Header>
      ) : null}
      <ScrollView
        className="flex-1 bg-background"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-8">
        <View className="mb-4 h-10 w-10 items-center justify-center rounded-xl bg-primary">
          <Text className="text-lg font-bold text-primary-foreground">F</Text>
        </View>

        {step === 'intro' ? (
          <View className="gap-4">
            <Text variant="h3">Crea tu identidad fiscal</Text>
            <Text variant="muted" className="leading-relaxed">
              Conecta tu e-firma para descargar tus facturas del SAT y completar tu perfil fiscal.
              Solo toma un minuto.
            </Text>
            <Button onPress={() => setStep('fiel')} textClassName="font-semibold">
              Comenzar
            </Button>
          </View>
        ) : null}

        {step === 'fiel' ? (
          <View className="gap-4">
            <Text variant="h3">Conecta tu e-firma</Text>

            {efirmasLoading ? (
              <ActivityIndicator size="small" color="#0B57D0" />
            ) : efirmas.length > 0 ? (
              <View className="gap-2">
                <Text variant="muted" className="text-sm font-semibold">
                  Ya tienes e-firmas en esta máquina:
                </Text>
                {efirmas.map((e) => (
                  <Pressable
                    key={e.rfc}
                    onPress={() => pickExistingEfirma(e)}
                    className="rounded-lg border border-border bg-background px-4 py-3"
                    accessibilityRole="button"
                  >
                    <Text className="text-sm font-semibold text-foreground">
                      {e.razonSocial ?? e.rfc}
                    </Text>
                    <Text variant="muted" className="text-xs">
                      {e.rfc}{e.hasPassword ? '' : ' · sin contraseña guardada'}
                    </Text>
                  </Pressable>
                ))}
                <View className="my-1 h-px bg-border" />
                <Text variant="muted" className="text-sm">
                  O sube una nueva:
                </Text>
              </View>
            ) : (
              <Text variant="muted" className="leading-relaxed">
                Sube tu certificado (.cer) y llave privada (.key). Extraemos tu RFC y razón social
                automáticamente.
              </Text>
            )}

            <Pressable
              onPress={() => pickFile('cer', false)}
              className="rounded-lg border border-border bg-background px-4 py-3"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-foreground">
                {cerName ? `Certificado: ${cerName}` : 'Subir certificado (.cer)'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => pickFile('key', false)}
              className="rounded-lg border border-border bg-background px-4 py-3"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-foreground">
                {keyName ? `Llave: ${keyName}` : 'Subir llave privada (.key)'}
              </Text>
            </Pressable>
            <PasswordField value={password} onChange={setPassword} placeholder="Contraseña de la llave" />

            <Button onPress={submitFiel} loading={submitting} textClassName="font-semibold">
              Continuar
            </Button>
          </View>
        ) : null}

        {step === 'perfil' ? (
          // z-index: eleva todo el paso sobre el texto del keyring (sibling de
          // este contenedor); el wrapper del régimen ya eleva sobre el botón.
          <View className="relative z-10 gap-4">
            <Text variant="h3">Tu perfil fiscal</Text>
            <Text variant="muted" className="leading-relaxed">
              Estos datos son del contribuyente y viven junto con tu identidad. Los usamos al facturar.
            </Text>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">RFC</Text>
              <Text className="rounded-md border border-border bg-muted/40 px-3 py-2.5 text-sm text-foreground">
                {rfc || '—'}
              </Text>
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Razón social / nombre</Text>
              <Input value={razonSocial} onChangeText={setRazonSocial} placeholder="Razón social" autoCapitalize="words" autoCorrect={false} />
            </View>

            <View>
              <Text className="mb-1.5 text-sm font-semibold text-foreground">Código postal</Text>
              <Input value={codigoPostal} onChangeText={(t) => setCodigoPostal(t.replace(/\D/g, ''))} placeholder="C.P. (5 dígitos)" keyboardType="number-pad" maxLength={5} />
            </View>

            {/* z-index: el dropdown flota sobre el botón "Continuar" siguiente. */}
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

            <Button onPress={submitPerfil} loading={submitting} textClassName="font-semibold">
              Continuar
            </Button>
          </View>
        ) : null}

        {step === 'csd' ? (
          <View className="gap-4">
            <Text variant="h3">¿Vas a facturar?</Text>
            <Text variant="muted" className="leading-relaxed">
              El CSD (Certificado de Sello Digital) te permite emitir facturas. Es opcional — puedes
              agregarlo después desde Identidad fiscal.
            </Text>

            {!csdCerB64 && !csdKeyB64 ? (
              <View className="gap-3">
                <Pressable
                  onPress={() => pickFile('cer', true)}
                  className="rounded-lg border border-border bg-background px-4 py-3"
                  accessibilityRole="button"
                >
                  <Text className="text-sm font-semibold text-foreground">
                    {csdCerName ? `Certificado CSD: ${csdCerName}` : 'Subir certificado CSD (.cer)'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => pickFile('key', true)}
                  className="rounded-lg border border-border bg-background px-4 py-3"
                  accessibilityRole="button"
                >
                  <Text className="text-sm font-semibold text-foreground">
                    {csdKeyName ? `Llave CSD: ${csdKeyName}` : 'Subir llave CSD (.key)'}
                  </Text>
                </Pressable>
                <PasswordField value={csdPassword} onChange={setCsdPassword} placeholder="Contraseña del CSD" />
                <Button onPress={submitCsd} loading={submitting} textClassName="font-semibold">
                  Guardar CSD y continuar
                </Button>
                <Button variant="outline" onPress={skipCsd} textClassName="font-semibold">
                  Saltar por ahora
                </Button>
              </View>
            ) : (
              <View className="gap-3">
                <PasswordField value={csdPassword} onChange={setCsdPassword} placeholder="Contraseña del CSD" />
                <Button onPress={submitCsd} loading={submitting} textClassName="font-semibold">
                  Guardar CSD y continuar
                </Button>
                <Button variant="outline" onPress={skipCsd} textClassName="font-semibold">
                  Saltar por ahora
                </Button>
              </View>
            )}
          </View>
        ) : null}

        {error ? (
          <Text variant="small" className="mt-4 rounded-lg bg-destructive/10 p-3 text-destructive">
            {error}
          </Text>
        ) : null}

        <Text variant="muted" className="mt-4 text-xs leading-relaxed">
          La contraseña se guarda solo en el keyring del sistema para firmar. Nunca se sube ni sale de
          esta máquina.
        </Text>
      </View>
      </ScrollView>
    </View>
  );
}
