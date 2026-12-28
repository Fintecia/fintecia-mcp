import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Cada import con query-string distinto devuelve una instancia de módulo
// fresca (sin el `cached` compartido), lo que permite testear el "primer run"
// de forma aislada. `homeDir` es inyectado explícito (Bun cachea os.homedir()).
async function loadFreshInstallId() {
  return import(`../src/telemetry/installId.ts?fresh=${Math.random()}`);
}

describe("getInstallId / isFirstInstall — primer run (mcp_installed)", () => {
  test("primer run: crea el install-id y reporta first install", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fintecia-installid-"));
    try {
      const mod = await loadFreshInstallId();
      expect(mod.isFirstInstall(dir)).toBe(true);

      const id = mod.getInstallId(dir);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(existsSync(path.join(dir, ".fintecia", "install-id"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("run posterior (install-id persistido): no es first install", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fintecia-installid-"));
    mkdirSync(path.join(dir, ".fintecia"), { recursive: true });
    writeFileSync(path.join(dir, ".fintecia", "install-id"), "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", {
      mode: 0o600,
    });
    try {
      const mod = await loadFreshInstallId();
      expect(mod.isFirstInstall(dir)).toBe(false);
      expect(mod.getInstallId(dir)).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
