import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isBinaryBuild } from "./version.js";

/**
 * Ruta del build web de la webapp (seed empaquetada, Fase 1 del asset OTA).
 *
 * - npm/dev: `<raíz del paquete>/webapp-dist` (copiada desde el repo webapp
 *   con `expo export --platform web`).
 * - binario: embebida con `--asset webapp-dist` junto al entrypoint
 *   (`import.meta.dir`).
 *
 * `FINTECIA_WEBAPP_DIST` sigue teniendo prioridad (override para desarrollo).
 */
export function bundledWebappDist(): string {
  const dir = dirname(fileURLToPath(import.meta.url));
  return isBinaryBuild()
    ? join(dir, "webapp-dist")
    : join(dir, "..", "..", "webapp-dist");
}
