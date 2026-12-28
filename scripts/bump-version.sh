#!/usr/bin/env bash
# Bump de versión del paquete (binario) del MCP.
#
# Actualiza `package.json` + `package-lock.json` de forma atómica vía
# `npm version --no-git-tag-version` (toca las 2 líneas del lock: raíz y
# `packages[""]`), homólogo al `sync-version.sh` del MVP pero con `package.json`
# como fuente única (el MCP no tiene archivo `VERSION` separado).
# Luego valida la paridad con el mismo guard que corre en CI (`check-version.mjs`).
#
# La webapp tiene su propio bump desacoplado: `scripts/bump-webapp-version.sh`.
#
# Uso: bash scripts/bump-version.sh <nueva-versión>
#      ej: bash scripts/bump-version.sh 1.7.0
set -euo pipefail

VERSION="${1:?uso: bash scripts/bump-version.sh <nueva-versión>}"

# Valida semver (falla temprano si el argumento está mal).
if ! echo "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$'; then
  echo "✗ versión inválida: '$VERSION' (se espera semver, ej. 1.7.0)" >&2
  exit 1
fi

# package.json + package-lock.json (sin tag de git).
npm version "$VERSION" --no-git-tag-version

# Validar paridad package.json == package-lock.json (el guard de CI).
node scripts/check-version.mjs

echo "✅ [bump-version] OK — package.json + package-lock.json → $VERSION"
