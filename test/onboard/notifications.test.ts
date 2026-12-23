import { describe, test, expect } from "bun:test";
import { buildNotifications } from "../../src/onboard/notifications.js";
import type { FielStore, FielCredentials } from "../../src/fiel/store.js";
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CER = readFileSync(path.resolve(process.cwd(), "test/fixtures/fiel.cer"), "utf8");

function memoryStore(creds: Record<string, Partial<Record<"fiel" | "csd", FielCredentials>>>): FielStore {
  return {
    async list() {
      return Object.keys(creds).sort();
    },
    async load(rfc: string, tipo?: "fiel" | "csd") {
      const t = tipo ?? "fiel";
      return creds[rfc]?.[t] ?? null;
    },
    async store() {},
    async remove() {},
  };
}

describe("buildNotifications", () => {
  test("reports e-firma expiry (expiringSoon when within 30 days)", async () => {
    // El cert vence en 2036; con un `now` fijo en 2036-10-20 está a ~17 días.
    const now = new Date("2036-10-20T00:00:00Z");
    const store = memoryStore({
      ABC831011XYZ: {
        fiel: { rfc: "ABC831011XYZ", tipo: "fiel", certPem: CER, keyPem: "k" },
      },
    });

    const result = await buildNotifications({
      store,
      autoDownload: { enabled: true, frequencyHours: 24 },
      downloadsDir: mkdtempSync(path.join(tmpdir(), "notif-")),
      now: () => now,
    });

    expect(result.credenciales).toHaveLength(1);
    expect(result.credenciales[0].tipo).toBe("fiel");
    expect(result.credenciales[0].expiringSoon).toBe(true);
    expect(result.credenciales[0].expired).toBe(false);
    expect(result.autoDownload.enabled).toBe(true);
    expect(result.lastSyncAt).toBeNull();
  });

  test("reports expired when now is past validTo", async () => {
    const now = new Date("2037-01-01T00:00:00Z");
    const store = memoryStore({
      ABC831011XYZ: {
        fiel: { rfc: "ABC831011XYZ", tipo: "fiel", certPem: CER, keyPem: "k" },
      },
    });

    const result = await buildNotifications({
      store,
      autoDownload: { enabled: false, frequencyHours: 24 },
      downloadsDir: mkdtempSync(path.join(tmpdir(), "notif-")),
      now: () => now,
    });

    expect(result.credenciales[0].expired).toBe(true);
    expect(result.credenciales[0].expiringSoon).toBe(false);
  });

  test("includes CSD and FIEL as separate credential entries", async () => {
    const now = new Date("2026-12-11T00:00:00Z");
    const store = memoryStore({
      ABC831011XYZ: {
        fiel: { rfc: "ABC831011XYZ", tipo: "fiel", certPem: CER, keyPem: "k" },
        csd: { rfc: "ABC831011XYZ", tipo: "csd", certPem: CER, keyPem: "k" },
      },
    });

    const result = await buildNotifications({
      store,
      autoDownload: { enabled: false, frequencyHours: 24 },
      downloadsDir: mkdtempSync(path.join(tmpdir(), "notif-")),
      now: () => now,
    });

    expect(result.credenciales.map((c) => c.tipo).sort()).toEqual(["csd", "fiel"]);
  });

  test("derives lastSyncAt from the newest download zip mtime", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "notif-sync-"));
    const requestDir = path.join(dir, "RFC111111111_2026-12-01_2026-12-11");
    const tipoDir = path.join(requestDir, "recibidos");
    mkdirSync(tipoDir, { recursive: true });
    writeFileSync(path.join(tipoDir, "000.zip"), "zip");
    const mtime = new Date("2026-12-10T10:00:00Z");
    const { utimesSync } = await import("node:fs");
    utimesSync(path.join(tipoDir, "000.zip"), mtime, mtime);

    const result = await buildNotifications({
      store: memoryStore({}),
      autoDownload: { enabled: true, frequencyHours: 24 },
      downloadsDir: dir,
      now: () => new Date("2026-12-11T00:00:00Z"),
    });

    expect(result.lastSyncAt).not.toBeNull();
    expect(new Date(result.lastSyncAt!).getTime()).toBe(mtime.getTime());
    rmSync(dir, { recursive: true, force: true });
  });

  test("downloadStatus defaults to null when not injected", async () => {
    const result = await buildNotifications({
      store: memoryStore({}),
      autoDownload: { frequencyHours: 24, enabledRfcs: [] },
      downloadsDir: mkdtempSync(path.join(tmpdir(), "notif-status-")),
    });
    expect(result.downloadStatus).toBeNull();
  });

  test("downloadStatus passes through the injected status", async () => {
    const status = { state: "idle" as const, runningPhase: null, lastRun: null, history: [] };
    const result = await buildNotifications({
      store: memoryStore({}),
      autoDownload: { frequencyHours: 24, enabledRfcs: [] },
      downloadsDir: mkdtempSync(path.join(tmpdir(), "notif-status-")),
      downloadStatus: status,
    });
    expect(result.downloadStatus).toBe(status);
  });
});
