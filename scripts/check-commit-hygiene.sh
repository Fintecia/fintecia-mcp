#!/usr/bin/env bash
#
# check-commit-hygiene.sh
#
# Guard de higiene de commits públicos: el repo `mcp` (GitHub, público) no debe
# exponer implementación interna del backend en los mensajes de commit.
# Ver "Público vs. privado" + "Mensajes de commit del mcp en alto nivel" en el
# AGENTS.md del workspace.
#
# Escanea los commits a pushear ($BASE_REF..HEAD) y falla si el mensaje expone
# un patrón de implementación interna (endpoint, auth, cifrado, env var).
#
# Uso: scripts/check-commit-hygiene.sh [base-ref]   (default: origin/main)
#
# Exit: 0 = mensajes limpios (o sin commits a revisar); 1 = patrón baneado o no se puede escanear.

set -uo pipefail

# La raíz se puede sobreescribir (p.ej. en tests) vía CHECK_COMMIT_HYGIENE_ROOT.
REPO_ROOT="${CHECK_COMMIT_HYGIENE_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BASE_REF="${1:-origin/main}"

# Patrones baneados (implementación interna del backend, NO del mcp).
# Regex por línea; grep -qiE. Solo patrones no ambiguos: `session`/`token`/
# `Origin` se excluyen por dar falsos positivos ("sync with origin",
# "token refresh") en mensajes legítimos.
BANNED_PATTERNS=(
  '/api/v1'
  'idToken'
  'FINTECIA_'
  'cifrado-at-rest'
  'keychain'
)

drift=0
fail() { echo "check-commit-hygiene: $*" >&2; drift=1; }

# Refrescar el remote para no escanear commits ya pusheados con un ref stale.
git -C "$REPO_ROOT" fetch --quiet origin 2>/dev/null || true

if ! git -C "$REPO_ROOT" rev-parse --verify "$BASE_REF" >/dev/null 2>&1; then
  echo "check-commit-hygiene: no se puede escanear: '$BASE_REF' no existe tras fetch. Configurá el remote o corré 'git fetch origin'." >&2
  exit 1
fi

commits="$(git -C "$REPO_ROOT" log --format='%H' "$BASE_REF..HEAD" 2>/dev/null)"

if [[ -z "$commits" ]]; then
  echo "sin commits a revisar"
  exit 0
fi

while IFS= read -r hash; do
  msg="$(git -C "$REPO_ROOT" log -1 --format='%B' "$hash" 2>/dev/null)"
  for pat in "${BANNED_PATTERNS[@]}"; do
    if grep -qiE "$pat" <<< "$msg"; then
      fail "commit $(echo "$hash" | cut -c1-7) expone '$pat' (implementación interna). Reescribí el mensaje a alto nivel."
      break
    fi
  done
done <<< "$commits"

if [[ "$drift" -eq 0 ]]; then
  echo "mensajes de commit limpios"
else
  echo "patrones baneados en commits (ver arriba)"
fi
exit "$drift"
