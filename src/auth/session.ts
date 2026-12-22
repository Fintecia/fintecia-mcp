/**
 * Auth session (loopback OAuth result). The local web page performs the
 * Firebase sign-in (Google + MFA) and POSTs the tokens to the local server,
 * which stores them here for the process lifetime.
 *
 * The ID token is short-lived (~1h): `getFreshIdToken` transparently refreshes
 * it via the refresh token (Firebase Secure Token API) so authenticated tools
 * keep working across long agent sessions. In-memory only — disk persistence
 * (surviving MCP restarts) is a follow-up.
 */

import type { Keychain } from "../keychain/keychain.js";

export interface AuthSession {
  idToken: string;
  refreshToken: string;
}

/** Clave del keychain donde se persiste la sesión (sobrevive reinicios). */
export const SESSION_KEY = "auth-session";

/** Base64url-decode a JWT payload and read its `exp` (Unix seconds). */
function idTokenExp(idToken: string): number | null {
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return null;
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { exp?: unknown };
    return typeof decoded.exp === "number" ? decoded.exp : null;
  } catch {
    return null;
  }
}

/** True when the idToken is expired or within `bufferSeconds` of expiring. */
export function isIdTokenExpired(idToken: string, bufferSeconds = 60): boolean {
  const exp = idTokenExp(idToken);
  if (exp === null) return true; // unparseable → treat as expired
  return Date.now() / 1000 >= exp - bufferSeconds;
}

/** Exchange a Firebase refresh token for fresh tokens (Secure Token API). */
export async function refreshIdToken(
  refreshToken: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ idToken: string; refreshToken?: string } | null> {
  // Timeout: sin él, un hang del refresh (red/firewall) dejaría la conexión del
  // proxy sin respuesta → "Failed to fetch" en el navegador (issue #78).
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchFn(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id_token?: string;
      refresh_token?: string;
    };
    if (!data.id_token) return null;
    return { idToken: data.id_token, refreshToken: data.refresh_token };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export class SessionStore {
  private session: AuthSession | null = null;

  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  set(session: AuthSession): void {
    this.session = session;
  }

  get(): AuthSession | null {
    return this.session;
  }

  clear(): void {
    this.session = null;
  }

  get idToken(): string | null {
    return this.session?.idToken ?? null;
  }

  /**
   * Persiste la sesión en el keychain del SO (cifrada en reposo, igual que la
   * contraseña de la FIEL) para sobrevivir reinicios del MCP. Best-effort: sin
   * keyring disponible, la sesión queda solo en memoria.
   */
  async persist(keychain: Keychain): Promise<void> {
    if (!this.session) return;
    try {
      await keychain.set(SESSION_KEY, JSON.stringify(this.session));
    } catch {
      // keychain no disponible → solo memoria (re-login en el próximo arranque)
    }
  }

  /** Carga la sesión persistida del keychain, si existe y es válida. */
  async load(keychain: Keychain): Promise<void> {
    try {
      const raw = await keychain.get(SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AuthSession>;
      if (parsed.idToken && parsed.refreshToken) {
        this.session = { idToken: parsed.idToken, refreshToken: parsed.refreshToken };
      }
    } catch {
      // keychain no disponible o datos corruptos → sesión en memoria vacía
    }
  }

  /** Borra la sesión persistida (logout). */
  async clearPersisted(keychain: Keychain): Promise<void> {
    try {
      await keychain.delete(SESSION_KEY);
    } catch {
      // best-effort
    }
  }

  /** Returns a non-expired idToken, refreshing via the refresh token as needed. */
  async getFreshIdToken(apiKey: string): Promise<string | null> {
    if (!this.session) return null;
    if (!isIdTokenExpired(this.session.idToken)) return this.session.idToken;
    const tokens = await refreshIdToken(
      this.session.refreshToken,
      apiKey,
      this.fetchFn,
    );
    if (!tokens) return null;
    this.session.idToken = tokens.idToken;
    if (tokens.refreshToken) this.session.refreshToken = tokens.refreshToken;
    return this.session.idToken;
  }
}
