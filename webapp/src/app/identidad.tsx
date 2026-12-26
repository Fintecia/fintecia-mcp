import { useCallback, useEffect, useMemo, useState } from "react";
import { View, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Header, HeaderLeft, HeaderTitle, HeaderBackButton } from "@/components/ui/header";
import { useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";

// Tipos aceptados (igual que onboard).
const CERT_TYPES = ['.cer', '.crt', '.pem', 'application/x-x509-ca-cert', 'application/pkix-cert', 'application/x-pem-file'];
const KEY_TYPES = ['.key', '.pem', 'application/x-pem-file', 'application/pkcs8'];

function toRawBase64(b64: string): string {
  const idx = b64.indexOf(',');
  return idx >= 0 ? b64.slice(idx + 1) : b64;
}

/** Descarga un binario base64 (web: anchor con data URL; nativo: cache + preview). */
async function downloadBase64(b64: string, filename: string): Promise<void> {
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = `data:application/octet-stream;base64,${b64}`;
    a.download = filename;
    a.click();
    return;
  }
  const { EncodingType, File, Paths } = await import('expo-file-system');
  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true, intermediates: true });
  await file.write(b64, { encoding: EncodingType.Base64 });
  await file.preview({ mimeType: 'application/octet-stream', title: filename });
}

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
  tipo: 'fiel' | 'csd';
  razonSocial: string | null;
  validTo: string | null;
  hasPassword: boolean;
}

/**
 * Identidad fiscal (S2) — gestión de credenciales: listar e-firmas/CSD,
 * re-ingresar contraseña, eliminar, y agregar CSD. Equivalente a
 * `efirma_screen.dart` de Flutter. El arranque (onboard) ya no muestra esto.
 */
export default function IdentidadScreen() {
  const router = useRouter();
  const [efirmas, setEfirmas] = useState<EfirmaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Re-ingreso de contraseña (cuando el keyring no la tiene).
  const [relinkRfc, setRelinkRfc] = useState<string | null>(null);
  const [relinkTipo, setRelinkTipo] = useState<'fiel' | 'csd'>('fiel');
  const [relinkPassword, setRelinkPassword] = useState('');
  const [relinking, setRelinking] = useState(false);
  const [relinkError, setRelinkError] = useState<string | null>(null);
  const [relinkNotice, setRelinkNotice] = useState<string | null>(null);

  // Confirmación de borrado.
  const [deleteTarget, setDeleteTarget] = useState<{ rfc: string; tipo: 'fiel' | 'csd' } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Alta de CSD (solo CSD — la e-firma se agrega en onboard).
  const [addCsd, setAddCsd] = useState(false);
  const [csdCerB64, setCsdCerB64] = useState<string | null>(null);
  const [csdCerName, setCsdCerName] = useState<string | null>(null);
  const [csdKeyB64, setCsdKeyB64] = useState<string | null>(null);
  const [csdKeyName, setCsdKeyName] = useState<string | null>(null);
  const [csdPassword, setCsdPassword] = useState('');
  const [csdSaving, setCsdSaving] = useState(false);

  // Generar solicitud de CSD (.sdg) desde la e-firma local.
  const [genRfc, setGenRfc] = useState<string | null>(null);
  const [genSucursal, setGenSucursal] = useState('');
  const [genPassword, setGenPassword] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [genResult, setGenResult] = useState<{ nombreSdg: string } | null>(null);

  // Completar CSD (subir el .cer cuando el SAT lo emite).
  const [pendientes, setPendientes] = useState<string[]>([]);
  const [completeRfc, setCompleteRfc] = useState<string | null>(null);
  const [cerB64, setCerB64] = useState<string | null>(null);
  const [cerName, setCerName] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/efirmas');
      const body = (await res.json()) as { efirmas?: EfirmaItem[] };
      setEfirmas(body.efirmas ?? []);
      setError(null);
    } catch (e) {
      setError(`No se pudo cargar: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetch inicial al montar (mismo patrón que las otras pantallas).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Agrupa las credenciales por RFC (una card por contribuyente) y aplica el filtro.
  const grupos = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, { rfc: string; razonSocial: string | null; creds: EfirmaItem[] }>();
    for (const e of efirmas) {
      let g = map.get(e.rfc);
      if (!g) {
        g = { rfc: e.rfc, razonSocial: e.razonSocial, creds: [] };
        map.set(e.rfc, g);
      }
      g.creds.push(e);
    }
    return [...map.values()].filter((g) => {
      if (!q) return true;
      return g.rfc.toLowerCase().includes(q) || (g.razonSocial ?? '').toLowerCase().includes(q);
    });
  }, [efirmas, search]);

  const pickCsdFile = async (kind: 'cer' | 'key') => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: kind === 'cer' ? CERT_TYPES : KEY_TYPES,
        base64: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const b64 = asset.base64 ? toRawBase64(asset.base64) : null;
      if (kind === 'cer') { setCsdCerB64(b64); setCsdCerName(asset.name); } else { setCsdKeyB64(b64); setCsdKeyName(asset.name); }
      setError(null);
    } catch (e) {
      setError(`No se pudo leer el archivo: ${String(e)}`);
    }
  };

  const submitCsd = async () => {
    if (!csdCerB64 || !csdKeyB64) {
      setError('Completa certificado y llave del CSD.');
      return;
    }
    setCsdSaving(true);
    setError(null);
    try {
      const res = await fetch('/fiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cerB64: csdCerB64, keyB64: csdKeyB64, password: csdPassword, tipo: 'csd' }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo validar');
      setAddCsd(false);
      setCsdCerB64(null); setCsdCerName(null); setCsdKeyB64(null); setCsdKeyName(null); setCsdPassword('');
      await load();
    } catch (e) {
      setError(`No se pudo guardar el CSD: ${(e as Error).message}`);
    } finally {
      setCsdSaving(false);
    }
  };

  const submitRelink = async () => {
    if (!relinkRfc) return;
    setRelinking(true);
    setRelinkError(null);
    setRelinkNotice(null);
    try {
      const res = await fetch('/refiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc: relinkRfc, tipo: relinkTipo, password: relinkPassword }),
      });
      const body = (await res.json()) as { ok?: boolean; passwordPersisted?: boolean; keychainError?: string; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo guardar');
      if (body.passwordPersisted === false) {
        setRelinkNotice(`Contraseña válida pero NO pude guardarla en el keyring: ${body.keychainError ?? 'keyring no disponible'}`);
      } else {
        setRelinkNotice(`Contraseña guardada para ${relinkRfc}.`);
      }
      setRelinkRfc(null);
      setRelinkPassword('');
      await load();
    } catch (e) {
      setRelinkError(`No se pudo: ${(e as Error).message}`);
    } finally {
      setRelinking(false);
    }
  };

  const removeEfirma = async (rfc: string, tipo: 'fiel' | 'csd') => {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch('/fiel', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc, tipo }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo eliminar');
      setDeleteTarget(null);
      await load();
    } catch (e) {
      setError(`No se pudo eliminar: ${(e as Error).message}`);
    } finally {
      setDeleting(false);
    }
  };

  const loadPendientes = useCallback(async () => {
    try {
      const res = await fetch('/csd-pendientes');
      const body = (await res.json()) as { rfcs?: string[] };
      setPendientes(body.rfcs ?? []);
    } catch {
      // sin red → no se listan pendientes; no es crítico.
    }
  }, []);

  useEffect(() => {
    // Fetch inicial al montar (mismo patrón que load()).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPendientes();
  }, [loadPendientes]);

  const submitGenerar = async () => {
    if (!genRfc || !genSucursal.trim() || !genPassword) {
      setError('Elige una e-firma, escribe la sucursal y la contraseña del CSD.');
      return;
    }
    if (/[Ññ&]/.test(genRfc)) {
      setError('El RFC contiene Ñ o &, que el requerimiento del SAT no admite. Por ahora no podemos generar la solicitud.');
      return;
    }
    setGenLoading(true);
    setError(null);
    setGenResult(null);
    try {
      const res = await fetch('/csd-solicitud', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc: genRfc, sucursal: genSucursal.trim(), contrasena: genPassword }),
      });
      const body = (await res.json()) as { ok?: boolean; sdgBase64?: string; nombreSdg?: string; error?: string };
      if (!body.ok || !body.sdgBase64) throw new Error(body.error ?? 'no se pudo generar');
      await downloadBase64(body.sdgBase64, body.nombreSdg ?? `solicitud-csd.sdg`);
      setGenResult({ nombreSdg: body.nombreSdg ?? 'solicitud-csd.sdg' });
      setGenPassword('');
      await loadPendientes();
    } catch (e) {
      setError(`No se pudo generar la solicitud: ${(e as Error).message}`);
    } finally {
      setGenLoading(false);
    }
  };

  const pickCer = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: CERT_TYPES,
        base64: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      setCerB64(asset.base64 ? toRawBase64(asset.base64) : null);
      setCerName(asset.name);
      setError(null);
    } catch (e) {
      setError(`No se pudo leer el certificado: ${String(e)}`);
    }
  };

  const submitCompletar = async () => {
    if (!completeRfc || !cerB64) {
      setError('Sube el .cer del CSD.');
      return;
    }
    setCompleting(true);
    setError(null);
    try {
      const res = await fetch('/csd-completar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc: completeRfc, cerB64 }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) throw new Error(body.error ?? 'no se pudo completar');
      setCompleteRfc(null);
      setCerB64(null);
      setCerName(null);
      await load();
      await loadPendientes();
    } catch (e) {
      setError(`No se pudo completar el CSD: ${(e as Error).message}`);
    } finally {
      setCompleting(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-background">
      <Header>
        <HeaderLeft>
          <HeaderBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))} />
        </HeaderLeft>
        <HeaderTitle>Identidad fiscal</HeaderTitle>
      </Header>

      <View className="mx-auto w-full max-w-2xl px-6 py-6">
        <Text variant="muted" className="mb-4 text-sm leading-relaxed">
          Todas las credenciales guardadas en esta máquina — pueden ser de varios contribuyentes.
          La e-firma descarga CFDI; el CSD firma facturas. Nada sale de esta máquina.
        </Text>

        {error ? (
          <Text variant="small" className="mb-4 rounded-lg bg-destructive/10 p-3 text-destructive">{error}</Text>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color="#0B57D0" className="mt-8" />
        ) : efirmas.length === 0 ? (
          <Text variant="muted" className="mt-8 text-center text-sm">
            No hay credenciales. Vuelve al onboarding para conectar tu e-firma.
          </Text>
        ) : (
          <View className="gap-3">
            <Input
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por RFC o razón social"
              autoCapitalize="characters"
              autoCorrect={false}
            />

            {grupos.length === 0 ? (
              <Text variant="muted" className="mt-8 text-center text-sm">
                Sin coincidencias para «{search}».
              </Text>
            ) : (
              grupos.map((g) => (
                <View key={g.rfc} className="rounded-2xl border border-border bg-card p-4">
                  <View className="mb-3">
                    <Text className="text-[15px] font-bold text-foreground">{g.razonSocial ?? g.rfc}</Text>
                    <Text variant="muted" className="mt-0.5 text-xs">{g.rfc}</Text>
                  </View>
                  <View className="gap-2">
                    {g.creds.map((e) => (
                      <View key={`${e.rfc}:${e.tipo}`} className="rounded-xl border border-border/60 bg-background/50 p-3">
                        <View className="flex-row items-start justify-between">
                          <View className="flex-1 pr-3">
                            <Text className="text-sm font-semibold text-foreground">
                              {e.tipo === 'csd' ? 'CSD · firma facturas' : 'e-firma · descarga CFDI'}
                            </Text>
                            {e.validTo ? (
                              <Text variant="muted" className="mt-0.5 text-xs">
                                Vence: {new Date(e.validTo).toLocaleDateString('es-MX')}
                              </Text>
                            ) : null}
                          </View>
                          <Text className={`text-xs font-medium ${e.hasPassword ? 'text-foreground' : 'text-destructive'}`}>
                            {e.hasPassword ? '✓ lista' : '⚠ falta contraseña'}
                          </Text>
                        </View>

                        {!e.hasPassword && (relinkRfc !== e.rfc || relinkTipo !== e.tipo) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-2"
                            textClassName="text-xs font-semibold"
                            onPress={() => { setRelinkRfc(e.rfc); setRelinkTipo(e.tipo); setRelinkPassword(''); setRelinkError(null); setRelinkNotice(null); }}
                          >
                            Re-ingresar contraseña
                          </Button>
                        )}

                        {!e.hasPassword && relinkRfc === e.rfc && relinkTipo === e.tipo && (
                          <View className="mt-2 gap-2">
                            <PasswordField value={relinkPassword} onChange={setRelinkPassword} placeholder="Contraseña de la llave" />
                            <View className="flex-row gap-2">
                              <Button size="sm" className="flex-1" loading={relinking} onPress={submitRelink} textClassName="text-xs font-semibold">
                                Guardar
                              </Button>
                              <Button size="sm" variant="outline" onPress={() => setRelinkRfc(null)} textClassName="text-xs font-semibold">
                                Cancelar
                              </Button>
                            </View>
                            {relinkError ? <Text variant="small" className="text-destructive">{relinkError}</Text> : null}
                            {relinkNotice ? <Text variant="small" className="text-foreground">{relinkNotice}</Text> : null}
                          </View>
                        )}

                        {deleteTarget?.rfc === e.rfc && deleteTarget?.tipo === e.tipo ? (
                          <View className="mt-2 flex-row items-center gap-2">
                            <Text variant="muted" className="flex-1 text-xs">¿Eliminar {e.tipo === 'csd' ? 'CSD' : 'e-firma'}?</Text>
                            <Button size="sm" variant="destructive" loading={deleting} onPress={() => removeEfirma(e.rfc, e.tipo)} textClassName="text-xs font-semibold">
                              Sí
                            </Button>
                            <Button size="sm" variant="outline" onPress={() => setDeleteTarget(null)} textClassName="text-xs font-semibold">
                              No
                            </Button>
                          </View>
                        ) : (
                          <Button size="sm" variant="ghost" className="mt-2" textClassName="text-xs font-semibold text-destructive" onPress={() => setDeleteTarget({ rfc: e.rfc, tipo: e.tipo })}>
                            Eliminar
                          </Button>
                        )}
                      </View>
                    ))}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Alta de CSD */}
        <View className="mt-6 rounded-2xl border border-border bg-card p-4">
          <Text className="text-sm font-bold text-foreground">Agregar CSD (facturar)</Text>
          {addCsd ? (
            <View className="mt-3 gap-3">
              <Pressable onPress={() => pickCsdFile('cer')} className="rounded-lg border border-border bg-background px-4 py-3" accessibilityRole="button">
                <Text className="text-sm font-semibold text-foreground">{csdCerName ? `Certificado: ${csdCerName}` : 'Subir certificado (.cer)'}</Text>
              </Pressable>
              <Pressable onPress={() => pickCsdFile('key')} className="rounded-lg border border-border bg-background px-4 py-3" accessibilityRole="button">
                <Text className="text-sm font-semibold text-foreground">{csdKeyName ? `Llave: ${csdKeyName}` : 'Subir llave (.key)'}</Text>
              </Pressable>
              <PasswordField value={csdPassword} onChange={setCsdPassword} placeholder="Contraseña del CSD" />
              <View className="flex-row gap-2">
                <Button size="sm" className="flex-1" loading={csdSaving} onPress={submitCsd} textClassName="text-sm font-semibold">
                  Guardar
                </Button>
                <Button size="sm" variant="outline" onPress={() => { setAddCsd(false); setError(null); }} textClassName="text-sm font-semibold">
                  Cancelar
                </Button>
              </View>
            </View>
          ) : (
            <Button variant="outline" className="mt-3" onPress={() => setAddCsd(true)} textClassName="text-sm font-semibold">
              Agregar CSD
            </Button>
          )}
        </View>

        {/* Generar solicitud de CSD (.sdg) */}
        <View className="mt-6 rounded-2xl border border-border bg-card p-4">
          <Text className="text-sm font-bold text-foreground">Generar CSD (.sdg)</Text>
          <Text variant="muted" className="mt-1 text-xs leading-relaxed">
            Crea la solicitud de Certificado de Sello Digital desde tu e-firma (sin Java/Certifica).
            Descarga el .sdg, súbelo a CertiSAT Web y, cuando llegue el .cer (~24 h), cárgalo acá abajo.
          </Text>
          <Text variant="muted" className="mt-1 text-xs leading-relaxed">
            Limitaciones del trámite: la contraseña nueva debe ser ASCII (sin ñ ni acentos) y
            todavía no soportamos RFC con Ñ o &amp;.
          </Text>
          <View className="mt-3 gap-3">
            {efirmas.filter((e) => e.tipo === 'fiel').length === 0 ? (
              <Text variant="muted" className="text-xs">No hay e-firma configurada. Conéctala en el onboarding.</Text>
            ) : (
              <View className="gap-2">
                <Text variant="muted" className="text-xs">E-firma a usar:</Text>
                {efirmas
                  .filter((e) => e.tipo === 'fiel')
                  .map((e) => (
                    <Pressable
                      key={e.rfc}
                      onPress={() => setGenRfc(e.rfc)}
                      accessibilityRole="button"
                      className={`rounded-lg border px-3 py-2 ${genRfc === e.rfc ? 'border-primary bg-primary/10' : 'border-border bg-background'}`}
                    >
                      <Text className="text-sm font-semibold text-foreground">{e.razonSocial ?? e.rfc}</Text>
                      <Text variant="muted" className="text-xs">{e.rfc}</Text>
                    </Pressable>
                  ))}
              </View>
            )}
            {genRfc && /[Ññ&]/.test(genRfc) ? (
              <Text variant="small" className="rounded-lg bg-destructive/10 p-3 text-destructive">
                Tu RFC contiene Ñ o &amp;, que el requerimiento del SAT no admite (PrintableString).
                Por ahora no podemos generar la solicitud para este contribuyente.
              </Text>
            ) : null}
            <Input value={genSucursal} onChangeText={setGenSucursal} placeholder="Sucursal o unidad (ej. Matriz)" />
            <PasswordField value={genPassword} onChange={setGenPassword} placeholder="Contraseña NUEVA del CSD (ASCII)" />
            <Button
              loading={genLoading}
              disabled={!!genRfc && /[Ññ&]/.test(genRfc)}
              onPress={submitGenerar}
              textClassName="text-sm font-semibold"
            >
              Generar solicitud
            </Button>
            {genResult ? (
              <Text variant="small" className="rounded-lg bg-primary/10 p-3 text-foreground">
                Solicitud «{genResult.nombreSdg}» generada. Súbela a CertiSAT Web y, cuando tengas el .cer, cárgalo abajo.
              </Text>
            ) : null}
          </View>
        </View>

        {/* Completar CSD pendiente */}
        <View className="mt-6 rounded-2xl border border-border bg-card p-4">
          <Text className="text-sm font-bold text-foreground">Completar CSD (cargar .cer)</Text>
          {pendientes.length === 0 ? (
            <Text variant="muted" className="mt-1 text-xs">No hay CSD pendientes. Genera uno arriba.</Text>
          ) : (
            <View className="mt-3 gap-3">
              {pendientes.map((rfc) => (
                <View key={rfc} className="rounded-xl border border-border/60 bg-background/50 p-3">
                  <Text className="text-sm font-semibold text-foreground">{rfc}</Text>
                  {completeRfc === rfc ? (
                    <View className="mt-2 gap-2">
                      <Pressable onPress={pickCer} className="rounded-lg border border-border bg-background px-4 py-3" accessibilityRole="button">
                        <Text className="text-sm font-semibold text-foreground">{cerName ? `Certificado: ${cerName}` : 'Subir certificado (.cer)'}</Text>
                      </Pressable>
                      <View className="flex-row gap-2">
                        <Button size="sm" className="flex-1" loading={completing} onPress={submitCompletar} textClassName="text-xs font-semibold">
                          Completar
                        </Button>
                        <Button size="sm" variant="outline" onPress={() => { setCompleteRfc(null); setCerB64(null); setCerName(null); }} textClassName="text-xs font-semibold">
                          Cancelar
                        </Button>
                      </View>
                    </View>
                  ) : (
                    <Button size="sm" variant="outline" className="mt-2" onPress={() => { setCompleteRfc(rfc); setCerB64(null); setCerName(null); }} textClassName="text-xs font-semibold">
                      Subir .cer
                    </Button>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}
