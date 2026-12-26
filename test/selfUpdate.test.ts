import { afterEach, describe, expect, jest, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fetchReleaseInfo,
  installBinary,
  platformAssetName,
  selfUpdateBinary,
  type ReleaseInfo,
  type SelfUpdateDeps,
} from "../src/selfUpdate.js";

function release(overrides: Partial<ReleaseInfo> = {}): ReleaseInfo {
  return {
    version: "1.2.0",
    assets: [
      { name: "fintecia-mcp-linux-x64", url: "https://example.com/linux", sha256: "a".repeat(64) },
      { name: "fintecia-mcp-windows-x64.exe", url: "https://example.com/win", sha256: "b".repeat(64) },
    ],
    ...overrides,
  };
}

function deps(overrides: Partial<SelfUpdateDeps> = {}): SelfUpdateDeps {
  return {
    fetchRelease: async () => release(),
    getInstalledVersion: () => "1.1.1",
    assetName: () => "fintecia-mcp-linux-x64",
    download: async () => Buffer.from("bin"),
    hash: () => "a".repeat(64),
    executablePath: () => "/usr/local/bin/fintecia-mcp-linux-x64",
    swap: () => {},
    notify: () => {},
    readLastCheck: () => null,
    writeLastCheck: () => {},
    now: () => 1_000_000,
    ...overrides,
  };
}

describe("platformAssetName", () => {
  test("linux x64 → fintecia-mcp-linux-x64", () => {
    expect(platformAssetName("linux", "x64")).toBe("fintecia-mcp-linux-x64");
  });
  test("win32 x64 → fintecia-mcp-windows-x64.exe", () => {
    expect(platformAssetName("win32", "x64")).toBe("fintecia-mcp-windows-x64.exe");
  });
  test("plataformas sin build → null", () => {
    expect(platformAssetName("darwin", "x64")).toBeNull();
    expect(platformAssetName("linux", "arm64")).toBeNull();
    expect(platformAssetName("win32", "arm64")).toBeNull();
  });
});

describe("fetchReleaseInfo", () => {
  test("parsea versión + assets con digest sha256", async () => {
    const fetchFn = jest.fn(async () =>
      new Response(
        JSON.stringify({
          tag_name: "v1.2.0",
          assets: [
            {
              name: "fintecia-mcp-linux-x64",
              browser_download_url: "https://e.com/l",
              digest: "sha256:" + "a".repeat(64),
            },
          ],
        }),
        { status: 200 },
      ),
    );
    expect(await fetchReleaseInfo(fetchFn)).toEqual({
      version: "1.2.0",
      assets: [{ name: "fintecia-mcp-linux-x64", url: "https://e.com/l", sha256: "a".repeat(64) }],
    });
  });

  test("descarta assets sin sha256 válido o sin url https", async () => {
    const fetchFn = jest.fn(async () =>
      new Response(
        JSON.stringify({
          tag_name: "v1.2.0",
          assets: [
            { name: "bad", browser_download_url: "https://e.com/b", digest: "sha256:short" },
            { name: "no-url", browser_download_url: "", digest: "sha256:" + "c".repeat(64) },
            { name: "good", browser_download_url: "https://e.com/g", digest: "sha256:" + "c".repeat(64) },
          ],
        }),
        { status: 200 },
      ),
    );
    const info = await fetchReleaseInfo(fetchFn);
    expect(info?.assets).toEqual([{ name: "good", url: "https://e.com/g", sha256: "c".repeat(64) }]);
  });

  test("devuelve null si el release no responde ok o no trae assets", async () => {
    const notOk = jest.fn(async () => new Response("{}", { status: 404 }));
    expect(await fetchReleaseInfo(notOk)).toBeNull();

    const noAssets = jest.fn(async () =>
      new Response(JSON.stringify({ tag_name: "v1.2.0", assets: [] }), { status: 200 }),
    );
    expect(await fetchReleaseInfo(noAssets)).toBeNull();
  });
});

describe("installBinary", () => {
  test("escribe el binario nuevo y conserva el respaldo .old", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfupdate-"));
    try {
      const target = join(dir, "fintecia-mcp-linux-x64");
      writeFileSync(target, "old-binary");
      installBinary(Buffer.from("new-binary"), target);
      expect(readFileSync(target, "utf8")).toBe("new-binary");
      // El respaldo .old queda para recuperación manual.
      expect(readFileSync(`${target}.old`, "utf8")).toBe("old-binary");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("selfUpdateBinary", () => {
  const prevEnv = process.env.FINTECIA_UPDATE_CHECK;
  afterEach(() => {
    if (prevEnv === undefined) delete process.env.FINTECIA_UPDATE_CHECK;
    else process.env.FINTECIA_UPDATE_CHECK = prevEnv;
  });

  test("opt-out: no-op con FINTECIA_UPDATE_CHECK=off|0", async () => {
    for (const v of ["off", "0"]) {
      process.env.FINTECIA_UPDATE_CHECK = v;
      const fetchRelease = jest.fn(async () => release());
      await selfUpdateBinary(deps({ fetchRelease }));
      expect(fetchRelease).not.toHaveBeenCalled();
    }
  });

  test("TTL: salta si ya chequeó hace menos de 24h", async () => {
    const fetchRelease = jest.fn(async () => release());
    await selfUpdateBinary(
      deps({ fetchRelease, readLastCheck: () => 1_000_000, now: () => 1_000_000 + 60_000 }),
    );
    expect(fetchRelease).not.toHaveBeenCalled();
  });

  test("no-op cuando el instalado ya está al día", async () => {
    const swap = jest.fn();
    const notify = jest.fn();
    await selfUpdateBinary(deps({ getInstalledVersion: () => "1.2.0", swap, notify }));
    expect(swap).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  test("no-op cuando la plataforma no tiene build (assetName null)", async () => {
    const swap = jest.fn();
    await selfUpdateBinary(deps({ assetName: () => null, swap }));
    expect(swap).not.toHaveBeenCalled();
  });

  test("descarta y avisa cuando el sha256 no coincide (integridad no negociable)", async () => {
    const swap = jest.fn();
    const notify = jest.fn();
    await selfUpdateBinary(deps({ hash: () => "f".repeat(64), swap, notify }));
    expect(swap).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as string)).toContain("sha256");
  });

  test("feliz: descarga, verifica, reemplaza y notifica", async () => {
    const download = jest.fn(async () => Buffer.from("bin"));
    const hash = jest.fn(() => "a".repeat(64));
    const swap = jest.fn();
    const notify = jest.fn();
    const writeLastCheck = jest.fn();

    const ok = await selfUpdateBinary(deps({ download, hash, swap, notify, writeLastCheck }));

    expect(ok).toBe(true);
    expect(download).toHaveBeenCalledWith("https://example.com/linux");
    expect(hash).toHaveBeenCalledWith(Buffer.from("bin"));
    expect(swap).toHaveBeenCalledWith(Buffer.from("bin"), "/usr/local/bin/fintecia-mcp-linux-x64");
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as string)).toContain("v1.2.0");
    expect(writeLastCheck).toHaveBeenCalledWith(1_000_000);
  });

  test("avisa (no tira) si el swap falla", async () => {
    const swap = jest.fn(() => {
      throw new Error("boom");
    });
    const notify = jest.fn();
    const ok = await selfUpdateBinary(deps({ swap, notify }));
    expect(ok).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as string)).toContain("auto-actualizar");
  });

  test("avisa con hint de descarga manual si falla la descarga", async () => {
    const download = jest.fn(async () => null);
    const notify = jest.fn();
    const ok = await selfUpdateBinary(deps({ download, notify }));
    expect(ok).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as string)).toContain("github.com/Fintecia/fintecia-mcp/releases");
  });
});
