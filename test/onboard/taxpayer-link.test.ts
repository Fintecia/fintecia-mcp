import { describe, test, expect } from "bun:test";
import { startOnboardServer } from "../../src/onboard/server.js";
import { FileFielStore } from "../../src/fiel/store.js";
import { SessionStore } from "../../src/auth/session.js";
import type { Keychain } from "../../src/keychain/keychain.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const noopKeychain: Keychain = {
  set: async () => {},
  get: async () => null,
  delete: async () => {},
};

/** JWT falso con `exp` futuro: `getFreshIdToken` lo devuelve sin refresh. */
function fakeIdToken(expInSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + expInSeconds;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `header.${payload}.signature`;
}

describe("POST /api/taxpayer-link (login + binding)", () => {
  test("reenvía installId + channel y emite login_completed al linkar", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "taxpayer-link-"));
    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    const events: string[] = [];

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured.push({
        url: String(url),
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({ taxpayerId: "t1", joined: true }),
      } as Response;
    }) as unknown as typeof fetch;

    const session = new SessionStore();
    session.set({ idToken: fakeIdToken(), refreshToken: "refresh-token" });

    const { server, url } = await startOnboardServer(
      new FileFielStore(dir),
      session,
      undefined,
      noopKeychain,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      0, // puerto efímero
      undefined,
      (event: string) => events.push(event),
    );

    try {
      const res = await realFetch(`${url}/api/taxpayer-link`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rfc: "ABC831011XYZ", regimenFiscal: "612" }),
      });

      expect(res.status).toBe(200);
      // login_completed se emite una vez, tras el link exitoso.
      expect(events).toEqual(["login_completed"]);
      // El backend recibe la identidad del funnel (installId) + el body original.
      expect(captured).toHaveLength(1);
      expect(captured[0].url).toContain("/api/v1/mcp/taxpayer/link");
      expect(captured[0].body.rfc).toBe("ABC831011XYZ");
      expect(captured[0].body.regimenFiscal).toBe("612");
      expect(captured[0].body.installId).toMatch(/^[0-9a-f-]{36}$/);
    } finally {
      server.close();
      globalThis.fetch = realFetch;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("no emite login_completed si el link del backend falla", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "taxpayer-link-"));
    const events: string[] = [];

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return {
        ok: false,
        status: 500,
        json: async () => ({ error: "internal" }),
      } as Response;
    }) as unknown as typeof fetch;

    const session = new SessionStore();
    session.set({ idToken: fakeIdToken(), refreshToken: "refresh-token" });

    const { server, url } = await startOnboardServer(
      new FileFielStore(dir),
      session,
      undefined,
      noopKeychain,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      0,
      undefined,
      (event: string) => events.push(event),
    );

    try {
      const res = await realFetch(`${url}/api/taxpayer-link`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rfc: "ABC831011XYZ" }),
      });

      expect(res.status).toBe(500);
      expect(events).toEqual([]);
    } finally {
      server.close();
      globalThis.fetch = realFetch;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
