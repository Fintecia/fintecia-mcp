import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import type { CredencialTipo } from "../fiel/store.js";

const execFileAsync = promisify(execFile);

/**
 * OS keychain abstraction — stores the FIEL password so `cfdi_download` can
 * sign without re-prompting. The .cer/.key live in FileFielStore; only the
 * PASSWORD is keychain-held (the OS secure store is the one place it may be
 * persisted). Fallback (no keyring) returns null → re-prompt via onboarding.
 */

export interface Keychain {
  set(key: string, secret: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
}

const SERVICE = "fintecia-mcp";

/** macOS Keychain via `security` CLI. */
class MacKeychain implements Keychain {
  async set(key: string, secret: string): Promise<void> {
    // The `security` CLI has no stdin option for `-w`: the secret is briefly
    // visible in `ps` argv (milliseconds). Known limitation of the native-CLI
    // approach (no keytar); Linux avoids this via secret-tool stdin.
    await execFileAsync("security", [
      "add-generic-password",
      "-a", key,
      "-s", SERVICE,
      "-w", secret,
      "-U",
    ]);
  }
  async get(key: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync("security", [
        "find-generic-password",
        "-a", key,
        "-s", SERVICE,
        "-w",
      ]);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }
  async delete(key: string): Promise<void> {
    await execFileAsync("security", [
      "delete-generic-password",
      "-a", key,
      "-s", SERVICE,
    ]).catch(() => {});
  }
}

/** Windows DPAPI via PowerShell (ProtectData / UnprotectData). */
class WinKeychain implements Keychain {
  async set(key: string, secret: string): Promise<void> {
    // Secret via stdin (not argv): the base64 never appears in `ps`/Task Manager.
    // Stored format stays UTF8(base64(secret)) → backward-compatible.
    const b64 = Buffer.from(secret, "utf8").toString("base64");
    const script =
      `Add-Type -AssemblyName System.Security; ` +
      `$b64 = [Console]::In.ReadToEnd().Trim(); ` +
      `[IO.File]::WriteAllBytes($env:LOCALAPPDATA + '\\fintecia-${sanitizeWin(key)}', ` +
      `[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($b64), $null, 'CurrentUser'))`;
    // execFileSync (sync) because the async execFile has no `input`/stdin option;
    // mirrors the Linux keychain's secret-tool stdin call. Quick CLI, blocking is fine.
    execFileSync("powershell", ["-NoProfile", "-Command", script], { input: b64 });
  }
  async get(key: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync("powershell", [
        "-NoProfile", "-Command",
        `Add-Type -AssemblyName System.Security; ` +
          `$b=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($env:LOCALAPPDATA + '\\fintecia-${sanitizeWin(key)}'), $null, 'CurrentUser'); ` +
          `[Text.Encoding]::UTF8.GetString($b)`,
      ]);
      const b64 = stdout.trim();
      return b64 ? Buffer.from(b64, "base64").toString("utf8") : null;
    } catch {
      return null;
    }
  }
  async delete(key: string): Promise<void> {
    await execFileAsync("powershell", [
      "-NoProfile", "-Command",
      `Remove-Item ($env:LOCALAPPDATA + '\\fintecia-${sanitizeWin(key)}') -ErrorAction SilentlyContinue`,
    ]).catch(() => {});
  }
}

/** Linux libsecret via `secret-tool`. */
class LinuxKeychain implements Keychain {
  async set(key: string, secret: string): Promise<void> {
    // Throw on failure (consistent with Mac/Win): the caller must surface the
    // keyring error instead of silently dropping the password and leaving the
    // FIEL in an unrecoverable "stored but no password" state.
    execFileSync("secret-tool", [
      "store", "--label=fintecia-mcp", "service", SERVICE, "account", key,
    ], { input: secret, env: secretToolEnv() });
  }
  async get(key: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync("secret-tool", [
        "lookup", "service", SERVICE, "account", key,
      ], { env: secretToolEnv() });
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }
  async delete(key: string): Promise<void> {
    await execFileAsync("secret-tool", [
      "clear", "service", SERVICE, "account", key,
    ], { env: secretToolEnv() }).catch(() => {});
  }
}

/**
 * Environment for `secret-tool` calls. The MCP server often runs without the
 * desktop session's `DBUS_SESSION_BUS_ADDRESS` (e.g. launched from a headless
 * Inspector), so libsecret tries to autolaunch D-Bus — which needs X11
 * `$DISPLAY` and fails with "Cannot autolaunch D-Bus without X11 $DISPLAY".
 * Point it at the conventional systemd user bus instead when the socket exists.
 */
function secretToolEnv(): NodeJS.ProcessEnv {
  if (process.env.DBUS_SESSION_BUS_ADDRESS) return process.env;
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  if (uid === undefined) return process.env;
  const bus = `/run/user/${uid}/bus`;
  try {
    if (existsSync(bus)) {
      return { ...process.env, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}` };
    }
  } catch {
    /* ignore — fall through to the unmodified env */
  }
  return process.env;
}

/** No keyring available (e.g. headless Linux): nothing is persisted. */
class NullKeychain implements Keychain {
  async set(): Promise<void> {}
  async get(): Promise<string | null> {
    return null;
  }
  async delete(): Promise<void> {}
}

/** Pure platform → adapter selection (unit-testable). */
export function detectKeychain(platform: NodeJS.Platform): Keychain {
  switch (platform) {
    case "darwin":
      return new MacKeychain();
    case "win32":
      return new WinKeychain();
    case "linux":
      return new LinuxKeychain();
    default:
      return new NullKeychain();
  }
}

export function fielKeychainKey(rfc: string, tipo: CredencialTipo = "fiel"): string {
  return `${tipo}:${rfc.toUpperCase()}`;
}

function sanitizeWin(key: string): string {
  return key.replace(/[^A-Za-z0-9-]/g, "-");
}
