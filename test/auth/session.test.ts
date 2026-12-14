import {
  SessionStore,
  SESSION_KEY,
  isIdTokenExpired,
  refreshIdToken,
} from "../../src/auth/session.js";
import type { Keychain } from "../../src/keychain/keychain.js";

/** Minimal fake JWT with the given `exp` (Unix seconds). */
function makeJwt(exp: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `${header}.${payload}.sig`;
}

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const anHourAgo = () => Math.floor(Date.now() / 1000) - 3600;

function mockFetch(handler: (input: string, init?: RequestInit) => Response) {
  return handler as unknown as typeof fetch;
}

describe("isIdTokenExpired", () => {
  test("expired token → true", () => {
    expect(isIdTokenExpired(makeJwt(anHourAgo()))).toBe(true);
  });

  test("valid token → false", () => {
    expect(isIdTokenExpired(makeJwt(inAnHour()))).toBe(false);
  });

  test("unparseable token → true", () => {
    expect(isIdTokenExpired("not-a-jwt")).toBe(true);
  });
});

describe("refreshIdToken", () => {
  test("returns fresh tokens on 200", async () => {
    const fetchFn = mockFetch(() =>
      new Response(
        JSON.stringify({ id_token: "new-id", refresh_token: "new-ref" }),
        { status: 200 },
      ),
    );
    expect(await refreshIdToken("old-ref", "key", fetchFn)).toEqual({
      idToken: "new-id",
      refreshToken: "new-ref",
    });
  });

  test("returns null on non-200", async () => {
    const fetchFn = mockFetch(() => new Response("{}", { status: 400 }));
    expect(await refreshIdToken("old-ref", "key", fetchFn)).toBeNull();
  });

  test("returns null on network error", async () => {
    const fetchFn = mockFetch(() => {
      throw new Error("boom");
    });
    expect(await refreshIdToken("old-ref", "key", fetchFn)).toBeNull();
  });
});

describe("SessionStore.getFreshIdToken", () => {
  test("returns existing idToken when not expired", async () => {
    const id = makeJwt(inAnHour());
    const store = new SessionStore();
    store.set({ idToken: id, refreshToken: "ref" });
    expect(await store.getFreshIdToken("key")).toBe(id);
  });

  test("refreshes when expired and persists the new token", async () => {
    const store = new SessionStore(
      mockFetch(() =>
        new Response(
          JSON.stringify({ id_token: "new-id", refresh_token: "new-ref" }),
          { status: 200 },
        ),
      ),
    );
    store.set({ idToken: makeJwt(anHourAgo()), refreshToken: "old-ref" });
    expect(await store.getFreshIdToken("key")).toBe("new-id");
    // second call returns the now-fresh token without a further fetch
    expect(await store.getFreshIdToken("key")).toBe("new-id");
  });

  test("returns null when no session", async () => {
    const store = new SessionStore();
    expect(await store.getFreshIdToken("key")).toBeNull();
  });

  test("returns null when refresh fails", async () => {
    const store = new SessionStore(
      mockFetch(() => new Response("{}", { status: 400 })),
    );
    store.set({ idToken: makeJwt(anHourAgo()), refreshToken: "old-ref" });
    expect(await store.getFreshIdToken("key")).toBeNull();
  });
});

describe("SessionStore.persist/load", () => {
  /** Keychain in-memory (Map) para probar persistencia sin el SO keyring. */
  function memoryKeychain(): Keychain {
    const data = new Map<string, string>();
    return {
      async set(key: string, secret: string): Promise<void> {
        data.set(key, secret);
      },
      async get(key: string): Promise<string | null> {
        return data.get(key) ?? null;
      },
      async delete(key: string): Promise<void> {
        data.delete(key);
      },
    };
  }

  test("persist + load restaura la sesión en una instancia nueva", async () => {
    const keychain = memoryKeychain();
    const store = new SessionStore();
    store.set({ idToken: "id", refreshToken: "ref" });
    await store.persist(keychain);

    // Nueva instancia = simula reinicio del MCP.
    const reloaded = new SessionStore();
    await reloaded.load(keychain);
    expect(reloaded.get()).toEqual({ idToken: "id", refreshToken: "ref" });
  });

  test("load sin sesión persistida deja la sesión null", async () => {
    const reloaded = new SessionStore();
    await reloaded.load(memoryKeychain());
    expect(reloaded.get()).toBeNull();
  });

  test("load ignora datos corruptos", async () => {
    const keychain = memoryKeychain();
    await keychain.set(SESSION_KEY, "not-json");
    const store = new SessionStore();
    await store.load(keychain);
    expect(store.get()).toBeNull();
  });

  test("clearPersisted borra la sesión persistida", async () => {
    const keychain = memoryKeychain();
    const store = new SessionStore();
    store.set({ idToken: "id", refreshToken: "ref" });
    await store.persist(keychain);
    await store.clearPersisted(keychain);

    const reloaded = new SessionStore();
    await reloaded.load(keychain);
    expect(reloaded.get()).toBeNull();
  });
});
