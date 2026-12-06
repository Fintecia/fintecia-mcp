/**
 * Copia el build web de la webapp (repo hermano `webapp`) a `webapp-dist/`
 * para la seed empaquetada (Fase 1 del asset OTA). Idempotente: reemplaza el
 * contenido anterior.
 *
 * Uso: bun scripts/sync-webapp.ts
 */
import { cpSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const src = join(root, "..", "webapp", "dist");
const dest = join(root, "webapp-dist");

if (!existsSync(join(src, "index.html"))) {
  console.error(
    `✗ no encontré el build de la webapp en ${src}. Corré \`expo export --platform web\` en webapp/.`,
  );
  process.exit(1);
}

rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log(`✓ webapp sync: ${src} → ${dest}`);
