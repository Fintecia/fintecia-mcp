import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isBinaryBuild } from "./version.js";

/**
 * Ruta del build web de la webapp (seed empaquetada, Fase 1 del asset OTA).
 *
 * La webapp vive en `webapp/` (mismo repo) y se builda con
 * `expo export --platform web` → `webapp/dist`.
 *
 * - npm/dev: `<raíz>/webapp/dist`.
 * - binario: embebido con `--asset webapp/dist` junto al entrypoint
 *   (`import.meta.dir/dist`).
 *
 * `FINTECIA_WEBAPP_DIST` sigue teniendo prioridad (override para desarrollo).
 */
export function bundledWebappDist(): string {
  const dir = dirname(fileURLToPath(import.meta.url));
  return isBinaryBuild()
    ? join(dir, "dist")
    : join(dir, "..", "webapp", "dist");
}
