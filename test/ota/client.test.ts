import { afterEach, describe, expect, it } from "bun:test";
import { checkForWebappOta, versionDir } from "../../src/ota/client.js";

const manifest = (version: string) => ({
  version,
  sha256: "hash-esperado",
  url: "http://x/tar",
});

const baseDeps = (over: Record<string, unknown> = {}) => ({
  fetchManifest: async () => manifest("1.1.0"),
  download: async () => Buffer.from("tarball"),
  hash: () => "hash-esperado",
  extract: async () => {},
  getCurrentVersion: () => "1.0.0",
  readLastCheck: () => null,
  writeLastCheck: () => {},
  now: () => 1000,
  ...over,
});

describe("checkForWebappOta", () => {
  afterEach(() => {
    delete process.env.FINTECIA_OTA;
  });

  it("actualiza y extrae si hay versión más nueva con sha256 válido", async () => {
    let extracted: string | null = null;
    const ok = await checkForWebappOta(
      baseDeps({ extract: async (_b: Buffer, dir: string) => (extracted = dir) }),
    );
    expect(ok).toBe(true);
    expect(extracted).toContain("1.1.0");
  });

  it("no actualiza si la versión no es más nueva", async () => {
    const ok = await checkForWebappOta(
      baseDeps({ fetchManifest: async () => manifest("1.0.0") }),
    );
    expect(ok).toBe(false);
  });

  it("descarta (sin extraer) si el sha256 no coincide", async () => {
    let extracted = false;
    const ok = await checkForWebappOta(
      baseDeps({
        hash: () => "otro-hash",
        extract: async () => (extracted = true),
      }),
    );
    expect(ok).toBe(false);
    expect(extracted).toBe(false);
  });

  it("no re-checkea dentro del TTL", async () => {
    let fetchCount = 0;
    const ok = await checkForWebappOta(
      baseDeps({
        fetchManifest: async () => {
          fetchCount++;
          return null;
        },
        readLastCheck: () => 1000,
        now: () => 1000 + 60_000, // 1 min, dentro del día
      }),
    );
    expect(ok).toBe(false);
    expect(fetchCount).toBe(0);
  });

  it("se desactiva con FINTECIA_OTA=off", async () => {
    process.env.FINTECIA_OTA = "off";
    let fetchCount = 0;
    const ok = await checkForWebappOta(
      baseDeps({
        fetchManifest: async () => {
          fetchCount++;
          return manifest("1.1.0");
        },
      }),
    );
    expect(ok).toBe(false);
    expect(fetchCount).toBe(0);
  });
});

describe("versionDir", () => {
  it("sanitiza versiones que no son semver (sin path traversal)", () => {
    expect(versionDir("../evil")).not.toContain("evil");
    expect(versionDir("1.2.3")).toContain("1.2.3");
  });
});
