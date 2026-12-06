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
 */
declare const FINTECIA_BUILD_VERSION: string | undefined;

export function resolveVersion(): string {
  if (typeof FINTECIA_BUILD_VERSION === "string" && FINTECIA_BUILD_VERSION) {
    return FINTECIA_BUILD_VERSION;
  }
  const __dirname = dirname(fileURLToPath(import.meta.url));
  return (
    JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8")) as {
      version: string;
    }
  ).version;
}
