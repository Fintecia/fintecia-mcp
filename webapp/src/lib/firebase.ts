/**
 * Firebase Web SDK (público) — inicialización + auth.
 *
 * Los valores son públicos (config de cliente web, no secretos); son los mismos
 * que embebe el onboarding HTML del MCP (`mcp/src/auth/firebaseConfig.ts`).
 * Web-first: el SDK web (`firebase`) corre en `react-native-web`. Para nativo
 * (iOS/Android) después se cambia a `@react-native-firebase` o `expo-auth-session`.
 */

import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import {
  browserPopupRedirectResolver,
  connectAuthEmulator,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
  type UserCredential,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import { isLocalOrigin } from "./env";

export const firebaseConfig = {
  apiKey: "AIzaSyAt1DR0jI8h9GqaPo8kaSwVNL_4Hb3IhL8",
  authDomain: "app.fintecia.com.mx",
  projectId: "fintecia",
  appId: "1:608545925207:web:68758d816a6085dce39b12",
  storageBucket: "fintecia.firebasestorage.app",
  messagingSenderId: "608545925207",
};

/** Inicializa (o reutiliza) la app de Firebase. Idempotente. */
export function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

let authInstance: Auth | null = null;

/**
 * Auth emulator URL, SOLO para desarrollo local con el emulador corriendo.
 * Sin valor (default) = auth real de Firebase.
 *
 * El MCP distribuido sirve la webapp en loopback (127.0.0.1), así que
 * `isLocalOrigin()` NO distingue "dev con emulador" de "usuario final": si
 * dejáramos el default en el emulador, TODO arranque local iría al emulador
 * (bug: "Iniciar sesión con Google" redirigía a 127.0.0.1:9099). Por eso el
 * emulador es opt-in: solo se activa si se setea esta var explícitamente
 * (`EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR`, Metro la inlina en build).
 */
const AUTH_EMULATOR_URL = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR;

/**
 * Auth con `inMemoryPersistence`: el auth state (refresh token) NO se persiste
 * en localStorage/IndexedDB. El MCP guarda la sesión en memoria y refresca el
 * token; la webapp solo usa el auth durante el login (popup → handback) y no
 * necesita persistir nada en el browser.
 */
export function getFirebaseAuth(): Auth {
  if (authInstance) return authInstance;
  authInstance = initializeAuth(getFirebaseApp(), {
    persistence: inMemoryPersistence,
    // Requerido para `signInWithPopup`: sin resolver, `_popupRedirectResolver`
    // queda null y el popup tira `auth/argument-error`.
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  if (AUTH_EMULATOR_URL && isLocalOrigin()) {
    connectAuthEmulator(authInstance, AUTH_EMULATOR_URL);
  }
  return authInstance;
}

/**
 * Inicia sesión con Google (popup, web). Devuelve el `UserCredential` para
 * extraer `idToken` + `refreshToken` y mandarlos al MCP (loopback `/auth`).
 */
export function signInWithGoogle(): Promise<UserCredential> {
  const auth = getFirebaseAuth();
  return signInWithPopup(auth, new GoogleAuthProvider());
}
