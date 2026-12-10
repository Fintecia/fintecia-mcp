/**
 * Genera los assets OTA de la webapp (Fase 2 del asset OTA): un tarball
 * `.tar.gz` del build web + un manifest con versión y sha256. Se corre después
 * de `npm run build:webapp` (que deja el build en `webapp/dist`).
 *
 * La versión de la webapp es propia (webapp/package.json), desacoplada del
 * binario. El manifest se publica en el site `fintecia-webapp` (T2) y el cliente
 * del MCP (T3) lo usa para actualizar over-the-air con verificación de
 * integridad (sha256) y fallback a la seed.
 *
 * Uso: bun scripts/build-ota.ts
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const webappPkg = JSON.parse(
  readFileSync(join(root, "webapp", "package.json"), "utf8"),
) as { version: string };

const webappDist = join(root, "webapp", "dist");
const outDir = join(root, "dist-ota");
const tarballName = "webapp-dist.tar.gz";
const tarball = join(outDir, tarballName);
const manifestFile = join(outDir, "webapp-manifest.json");

// URL pública del tarball (site independiente `fintecia-webapp`, creado en T2).
// Configurable para staging/desarrollo.
const tarballUrl =
  process.env.FINTECIA_OTA_URL ?? `https://fintecia-webapp.web.app/${tarballName}`;

// Falla fast si el build web no existe (no publicar un manifest sin tarball).
if (!existsSync(join(webappDist, "index.html"))) {
  console.error(
    "✗ webapp/dist/index.html no existe — builda la webapp antes (npm run build:webapp).",
  );
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

// Tarball del build (contenido de webapp/dist en la raíz del archivo).
execFileSync("tar", ["-czf", tarball, "-C", webappDist, "."]);

// sha256 del tarball (integridad no negociable, S2).
const tarballBytes = readFileSync(tarball);
const sha256 = createHash("sha256").update(tarballBytes).digest("hex");

// Manifest: versión + hash + URL (un solo tarball, S1).
const manifest = {
  version: webappPkg.version,
  sha256,
  url: tarballUrl,
};
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");

console.log(`✓ ${tarball} (v${webappPkg.version})`);
console.log(`✓ ${manifestFile}`);
console.log(`  sha256=${sha256}`);
console.log(`  url=${tarballUrl}`);
