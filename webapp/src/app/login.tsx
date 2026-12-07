import { useState } from 'react';
import { View, Text, Pressable, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { signInWithGoogle } from '@/lib/firebase';

/**
 * Pantalla de login (Google, web). Replica el flujo del onboarding del MCP:
 * popup de Google → idToken + refreshToken. El handback al MCP (POST /auth en
 * el loopback) se cablea en el próximo paso; por ahora se resuelve el token y
 * se muestra el usuario.
 */
export default function LoginScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const credential = await signInWithGoogle();
      const idToken = await credential.user.getIdToken();
      const refreshToken = credential.user.refreshToken;

      // Handback: POST al MCP (loopback). El MCP sirve este build, así que es
      // same-origin (fetch relativo a "/auth") — sin CORS.
      const res = await fetch("/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken, refreshToken }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!body.ok) {
        throw new Error(body.error ?? "auth handback failed");
      }

      router.replace("/onboard");
    } catch (err) {
      const e = err as { code?: string; message?: string };
      setError(e.code ?? e.message ?? String(err));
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
          Conecta tu cuenta
        </Text>
        <Text className="mt-1.5 mb-7 text-sm leading-relaxed text-[#6B7280]">
          Inicia sesión con Google para continuar. Tus llaves nunca salen de esta máquina.
        </Text>

        <Pressable
          onPress={handleSignIn}
          disabled={loading}
          className="flex-row items-center justify-center gap-2.5 rounded-[10px] border border-[#E5E7EB] bg-white py-3 active:bg-[#F3F6FC]"
        >
          {loading ? (
            <ActivityIndicator size="small" color="#0B57D0" />
          ) : (
            <GoogleIcon />
          )}
          <Text className="text-[15px] font-semibold text-[#1F2937]">
            Iniciar sesión con Google
          </Text>
        </Pressable>

        {error ? (
          <Text className="mt-4 rounded-lg bg-[#FBECEB] p-3 text-sm text-[#B3261E]">
            No se pudo iniciar sesión: {error}
          </Text>
        ) : null}

        <Text className="mt-4 text-xs leading-relaxed text-[#6B7280]">
          La contraseña de tu e-firma se guarda solo en el keyring del sistema. Nunca se sube
          ni sale de esta máquina.
        </Text>
      </View>
    </View>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.28a12 12 0 0 0 0 10.78l4.01-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.6 4.58 1.79l3.44-3.44A11.98 11.98 0 0 0 1.28 6.61l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}
