#!/usr/bin/env bash
# Bump de versión de la webapp (desacoplada del binario, Fase OTA).
#
# Actualiza los tres lugares donde vive la versión de la webapp:
#   - webapp/package.json
#   - webapp/package-lock.json  (vía `npm version`)
#   - webapp/app.json           (expo.version — `npm version` NO lo toca)
#
# El `ota.yml` se dispara con el bump de `webapp/package.json`, así que este
# script es el camino canónico para publicar una versión nueva de la webapp.
#
# Uso: bash scripts/bump-webapp-version.sh <nueva-versión>
#      ej: bash scripts/bump-webapp-version.sh 1.0.1
set -euo pipefail

VERSION="${1:?uso: bash scripts/bump-webapp-version.sh <nueva-versión>}"

# Valida que sea semver (falla temprano si el argumento está mal).
if ! echo "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$'; then
  echo "✗ versión inválida: '$VERSION' (se espera semver, ej. 1.0.1)" >&2
  exit 1
fi

# package.json + package-lock.json (sin tag de git).
(cd webapp && npm version "$VERSION" --no-git-tag-version)

# app.json (expo.version) — npm version no lo actualiza.
node -e '
  const fs = require("node:fs");
  const p = "webapp/app.json";
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  j.expo.version = process.argv[1];
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
' "$VERSION"

echo "✓ webapp -> v$VERSION (package.json + package-lock.json + app.json)"
