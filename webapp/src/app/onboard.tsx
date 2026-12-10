import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, ScrollView } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { isLocalOrigin } from '@/lib/env';

// Tipos aceptados por campo (el `accept` del file picker web). `.cer`/`.crt`/`.pem`
// son certificados; `.key`/`.pem` son llaves privadas. Se agregan MIME por
// compatibilidad con nativo (iOS/Android usan MIME/UTI, no extensiones).
const CERT_TYPES = [
  '.cer', '.crt', '.pem',
  'application/x-x509-ca-cert', 'application/pkix-cert', 'application/x-pem-file',
];
const KEY_TYPES = [
  '.key', '.pem',
  'application/x-pem-file', 'application/pkcs8',
];

/** El picker web devuelve base64 como data URL (`data:...;base64,XXX`); el
 * backend (`decodeFileForFiel`) espera base64 crudo. Normaliza quitando el
 * prefijo si existe (en nativo viene crudo, sin coma). */
function toRawBase64(b64: string): string {
  const idx = b64.indexOf(',');
  return idx >= 0 ? b64.slice(idx + 1) : b64;
}

interface EfirmaItem {
  rfc: string;
  hasPassword: boolean;
}

interface PasswordFieldProps {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}

/** Input de contraseña con toggle de visibilidad (ojo). */
function PasswordField({ value, onChange, placeholder }: PasswordFieldProps) {
  const [show, setShow] = useState(false);
  return (
    <View className="relative justify-center">
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 pr-11 text-sm text-[#1F2937]"
      />
      <Pressable
        onPress={() => setShow((s) => !s)}
        accessibilityLabel={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        className="absolute right-0 top-0 h-full items-center justify-center px-3"
      >
        {show ? <EyeOffIcon /> : <EyeIcon />}
      </Pressable>
    </View>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

/**
 * Identidad Fiscal — gestión de credenciales (e-firma FIEL + CSD).
 *
 * Lista las e-firmas guardadas localmente (GET /efirmas), permite agregar
 * (POST /fiel), re-ingresar la contraseña cuando el keyring no la tiene
 * (POST /refiel) y eliminar (DELETE /fiel). La contraseña va directo al MCP
 * (loopback), nunca a la nube; el MCP la guarda solo en el keyring del sistema.
 */
export default function OnboardScreen() {
  const router = useRouter();

  const [mode, setMode] = useState<'list' | 'add'>('list');
  const [efirmas, setEfirmas] = useState<EfirmaItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Form de alta.
  const [tipo, setTipo] = useState<'fiel' | 'csd'>('fiel');
  const [cerB64, setCerB64] = useState<string | null>(null);
  const [cerName, setCerName] = useState<string | null>(null);
  const [keyB64, setKeyB64] = useState<string | null>(null);
  const [keyName, setKeyName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  // Re-ingreso de contraseña (cuando el keyring no la tiene).
  const [relinkRfc, setRelinkRfc] = useState<string | null>(null);
  const [relinkPassword, setRelinkPassword] = useState('');
  const [relinking, setRelinking] = useState(false);
  const [relinkError, setRelinkError] = useState<string | null>(null);
  const [relinkNotice, setRelinkNotice] = useState<string | null>(null);

  // Confirmación de borrado (evita `window.confirm`, no disponible en nativo).
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadEfirmas = async () => {
    try {
      const res = await fetch('/efirmas');
      const body = (await res.json()) as { efirmas?: EfirmaItem[] };
      const list = body.efirmas ?? [];
      setEfirmas(list);
      setMode(list.length === 0 ? 'add' : 'list');
      setListError(null);
    } catch (e) {
      setListError(`No se pudo cargar: ${String(e)}`);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    // Fetch-on-mount legítimo: el setState ocurre después del `await fetch`, no
    // en cascada síncrona. La regla react-hooks/set-state-in-effect (React 19)
    // es agresiva con este patrón idiomático.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadEfirmas();
  }, []);

  const pickFile = async (kind: 'cer' | 'key') => {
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
        setCerB64(b64);
        setCerName(asset.name);
      } else {
        setKeyB64(b64);
        setKeyName(asset.name);
      }
      setFormError(null);
    } catch (e) {
      setFormError(`No se pudo leer el archivo: ${String(e)}`);
    }
  };

  const submitAdd = async () => {
    if (!cerB64 || !keyB64) {
      setFormError('Faltan el certificado o la llave.');
      return;
    }
    if (!isLocalOrigin() && !password) {
      setFormError('Faltan la contraseña.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setFormNotice(null);
    try {
      const res = await fetch('/fiel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cerB64, keyB64, password, tipo }),
      });
      const body = (await res.json()) as {
        ok?: boolean; rfc?: string; passwordPersisted?: boolean; keychainError?: string; error?: string;
      };
      if (!body.ok) {
        throw new Error(body.error ?? 'no se pudo validar');
      }
      if (body.passwordPersisted === false) {
        setFormNotice(
          `E-firma válida · RFC ${body.rfc}. PERO no pude guardar la contraseña en el keyring (${body.keychainError ?? 'keyring no disponible'}). Reingrésala desde la lista.`,
        );
      }
      // Reset + volver a la lista.
      setCerB64(null); setCerName(null); setKeyB64(null); setKeyName(null); setPassword('');
      setFormNotice((n) => n ?? `${tipo === 'csd' ? 'CSD' : 'e-firma'} válida · RFC ${body.rfc}.`);
      await loadEfirmas();
    } catch (e) {
      setFormError(`No se pudo validar: ${(e as Error).message}`);
    } finally {
      setSubmitting(false);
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
        body: JSON.stringify({ rfc: relinkRfc, password: relinkPassword }),
      });
      const body = (await res.json()) as {
        ok?: boolean; passwordPersisted?: boolean; keychainError?: string; error?: string;
      };
      if (!body.ok) {
        throw new Error(body.error ?? 'no se pudo guardar');
      }
      if (body.passwordPersisted === false) {
        setRelinkNotice(`Contraseña válida pero NO pude guardarla en el keyring: ${body.keychainError ?? 'keyring no disponible'}`);
      } else {
        setRelinkNotice(`Contraseña guardada para ${relinkRfc}.`);
      }
      setRelinkRfc(null);
      setRelinkPassword('');
      await loadEfirmas();
    } catch (e) {
      setRelinkError(`No se pudo: ${(e as Error).message}`);
    } finally {
      setRelinking(false);
    }
  };

  const removeEfirma = async (rfc: string) => {
    setDeleting(true);
    setListError(null);
    try {
      const res = await fetch('/fiel', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rfc }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) {
        throw new Error(body.error ?? 'no se pudo eliminar');
      }
      setDeleteTarget(null);
      await loadEfirmas();
    } catch (e) {
      setListError(`No se pudo eliminar: ${(e as Error).message}`);
    } finally {
      setDeleting(false);
    }
  };

  const resetAddForm = () => {
    setTipo('fiel');
    setCerB64(null); setCerName(null);
    setKeyB64(null); setKeyName(null);
    setPassword('');
    setFormError(null);
    setFormNotice(null);
  };

  return (
    <View className="flex-1 bg-[#F6F8FC] px-6 py-8">
      <View className="w-full max-w-[440px] self-center rounded-2xl border border-[#E5E7EB] bg-white p-8 shadow-lg">
        <View className="mb-4 h-10 w-10 items-center justify-center rounded-[10px] bg-[#0B57D0]">
          <Text className="text-lg font-extrabold text-white">F</Text>
        </View>

        {mode === 'list' ? (
          <View className="gap-4">
            <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">Tus e-firmas</Text>
            <Text className="text-sm leading-relaxed text-[#6B7280]">
              Estas son las credenciales guardadas en esta máquina.
            </Text>

            {listLoading ? (
              <ActivityIndicator size="small" color="#0B57D0" />
            ) : (
              <ScrollView className="gap-2" style={{ maxHeight: 320 }}>
                {efirmas.map((e) => (
                  <View key={e.rfc} className="gap-2 rounded-lg border border-[#E5E7EB] p-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-[15px] font-semibold text-[#1F2937]">{e.rfc}</Text>
                      <Text className={`text-xs font-medium ${e.hasPassword ? 'text-[#1B873B]' : 'text-[#B3261E]'}`}>
                        {e.hasPassword ? '✓ lista para usar' : '⚠ falta la contraseña'}
                      </Text>
                    </View>

                    {!e.hasPassword && relinkRfc !== e.rfc && (
                      <Pressable
                        onPress={() => { setRelinkRfc(e.rfc); setRelinkPassword(''); setRelinkError(null); setRelinkNotice(null); }}
                        className="rounded-[8px] border border-[#E5E7EB] bg-white py-2 active:bg-[#F3F6FC]"
                      >
                        <Text className="text-center text-[13px] font-semibold text-[#1F2937]">Re-ingresar contraseña</Text>
                      </Pressable>
                    )}

                    {!e.hasPassword && relinkRfc === e.rfc && (
                      <View className="gap-2">
                        <PasswordField
                          value={relinkPassword}
                          onChange={setRelinkPassword}
                          placeholder="Contraseña de la llave"
                        />
                        <View className="flex-row gap-2">
                          <Pressable
                            onPress={() => void submitRelink()}
                            disabled={relinking}
                            className="flex-1 items-center rounded-[8px] bg-[#0B57D0] py-2 active:bg-[#0842A0]"
                          >
                            {relinking
                              ? <ActivityIndicator size="small" color="#fff" />
                              : <Text className="text-[13px] font-semibold text-white">Guardar</Text>}
                          </Pressable>
                          <Pressable
                            onPress={() => { setRelinkRfc(null); setRelinkPassword(''); }}
                            className="items-center rounded-[8px] border border-[#E5E7EB] bg-white px-3 py-2 active:bg-[#F3F6FC]"
                          >
                            <Text className="text-[13px] font-semibold text-[#6B7280]">Cancelar</Text>
                          </Pressable>
                        </View>
                        {relinkError ? (
                          <Text className="text-xs text-[#B3261E]">{relinkError}</Text>
                        ) : null}
                        {relinkNotice ? (
                          <Text className="text-xs text-[#1B873B]">{relinkNotice}</Text>
                        ) : null}
                      </View>
                    )}

                    {deleteTarget === e.rfc ? (
                      <View className="flex-row items-center gap-2">
                        <Text className="flex-1 text-xs text-[#6B7280]">¿Eliminar {e.rfc}?</Text>
                        <Pressable
                          onPress={() => void removeEfirma(e.rfc)}
                          disabled={deleting}
                          className="items-center rounded-[8px] bg-[#B3261E] px-3 py-2 active:bg-[#8E1F18]"
                        >
                          {deleting
                            ? <ActivityIndicator size="small" color="#fff" />
                            : <Text className="text-[13px] font-semibold text-white">Sí, eliminar</Text>}
                        </Pressable>
                        <Pressable
                          onPress={() => setDeleteTarget(null)}
                          className="items-center rounded-[8px] border border-[#E5E7EB] bg-white px-3 py-2 active:bg-[#F3F6FC]"
                        >
                          <Text className="text-[13px] font-semibold text-[#6B7280]">No</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => setDeleteTarget(e.rfc)}
                        className="items-center rounded-[8px] border border-[#E5E7EB] bg-white py-2 active:bg-[#F3F6FC]"
                      >
                        <Text className="text-center text-[13px] font-semibold text-[#B3261E]">Eliminar</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </ScrollView>
            )}

            {listError ? (
              <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{listError}</Text>
            ) : null}

            <Pressable
              onPress={() => { resetAddForm(); setMode('add'); }}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              <Text className="text-[15px] font-semibold text-white">Agregar otra e-firma</Text>
            </Pressable>

            {efirmas.length > 0 ? (
              <Pressable
                onPress={() => router.replace({ pathname: '/dashboard', params: { rfc: efirmas[0].rfc } })}
                className="items-center rounded-[10px] border border-[#E5E7EB] bg-white py-3 active:bg-[#F3F6FC]"
              >
                <Text className="text-[15px] font-semibold text-[#1F2937]">Continuar</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View className="gap-4">
            <Text className="text-[22px] font-bold tracking-tight text-[#1F2937]">Identidad Fiscal</Text>
            <Text className="text-sm leading-relaxed text-[#6B7280]">
              Carga tus credenciales fiscales. La e-firma descarga tus CFDI; el CSD firma tus facturas.
            </Text>

            <View className="flex-row rounded-[10px] border border-[#E5E7EB] p-1">
              {(['fiel', 'csd'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => {
                    setTipo(t);
                    setCerB64(null); setCerName(null); setKeyB64(null); setKeyName(null);
                  }}
                  className={`flex-1 items-center rounded-lg py-2 ${tipo === t ? 'bg-[#0B57D0]' : 'bg-transparent'}`}
                >
                  <Text className={`text-sm font-semibold ${tipo === t ? 'text-white' : 'text-[#6B7280]'}`}>
                    {t === 'fiel' ? 'e-firma (FIEL)' : 'CSD (firmar)'}
                  </Text>
                </Pressable>
              ))}
            </View>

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

            <PasswordField
              value={password}
              onChange={setPassword}
              placeholder="Contraseña de la llave"
            />

            <Pressable
              onPress={() => void submitAdd()}
              disabled={submitting}
              className="items-center rounded-[10px] bg-[#0B57D0] py-3 active:bg-[#0842A0]"
            >
              {submitting
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text className="text-[15px] font-semibold text-white">Guardar e-firma</Text>}
            </Pressable>

            {formError ? (
              <Text className="rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">{formError}</Text>
            ) : null}
            {formNotice ? (
              <Text className="rounded-lg bg-[#EAF6EE] p-3 text-sm text-[#1B873B]">{formNotice}</Text>
            ) : null}

            <Pressable
              onPress={() => { setMode('list'); setFormError(null); setFormNotice(null); }}
              className="items-center rounded-[10px] border border-[#E5E7EB] bg-white py-3 active:bg-[#F3F6FC]"
            >
              <Text className="text-[15px] font-semibold text-[#6B7280]">← Volver a la lista</Text>
            </Pressable>
          </View>
        )}

        <Text className="mt-4 text-xs leading-relaxed text-[#6B7280]">
          La contraseña se guarda solo en el keyring del sistema para firmar. Nunca se sube ni sale de esta máquina.
        </Text>
      </View>
    </View>
  );
}
