import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Versión del MCP, resuelta según el build:
 *
 * - Binario compilado (`bun build --compile`): la versión se inyecta en build
 *   time via `--define FINTECIA_BUILD_VERSION='"<v>"'`, porque dentro del
 *   binario no hay un `package.json` en disco que leer (`import.meta.url`
 *   apunta al filesystem virtual `$bunfs`).
 * - Paquete npm y dev (`tsc` → `dist/`): se lee `../package.json` (fuente
 *   única de la versión), igual que antes.
 *
 * `explicit` es solo para tests: permite cubrir la rama del build time sin
 * depender del define global.
 */
declare const FINTECIA_BUILD_VERSION: string | undefined;
declare const FINTECIA_WEBAPP_VERSION: string | undefined;

export function resolveVersion(explicit?: string): string {
  const buildVersion =
    explicit ??
    (typeof FINTECIA_BUILD_VERSION === "string" ? FINTECIA_BUILD_VERSION : undefined);
  if (buildVersion) {
    return buildVersion;
  }
  const __dirname = dirname(fileURLToPath(import.meta.url));
  return (
    JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8")) as {
      version: string;
    }
  ).version;
}

/**
 * Versión de la webapp (seed empaquetada), desacoplada del binario. En el
 * binario compilado se inyecta en build time (`FINTECIA_WEBAPP_VERSION`); en
 * dev/npm se lee `webapp/package.json`. Devuelve null si no está disponible.
 */
export function resolveWebappVersion(): string | null {
  const buildVersion =
    typeof FINTECIA_WEBAPP_VERSION === "string" && FINTECIA_WEBAPP_VERSION !== ""
      ? FINTECIA_WEBAPP_VERSION
      : undefined;
  if (buildVersion) return buildVersion;
  try {
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(
      readFileSync(join(__dirname, "../webapp/package.json"), "utf8"),
    ) as { version?: string };
    return pkg.version ?? null;
  } catch {
    return null;
  }
}

/** True en el binario compilado (versión inyectada en build time). */
export function isBinaryBuild(): boolean {
  return typeof FINTECIA_BUILD_VERSION === "string" && FINTECIA_BUILD_VERSION !== "";
}
