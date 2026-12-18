#!/usr/bin/env bash
# Tests del guard check-commit-hygiene.sh: exit 0 (limpio), exit 1 (patrón
# baneado) y exit 1 (base ref ausente, fail-closed), sobre un repo git temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-commit-hygiene.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0

assert_exit() { # $1 = exit esperado; resto = descripción
  local rc=$?
  local expected="$1"; shift
  if [ "$rc" -eq "$expected" ]; then
    echo "  ✅ $*"; pass=$((pass+1))
  else
    echo "  ❌ $* (esperaba exit $expected, obtuve $rc)"; fail=$((fail+1))
  fi
}

run_guard() { # $1 = base ref
  CHECK_COMMIT_HYGIENE_ROOT="$TMP" "$GUARD" "$1" >/dev/null 2>&1
}

git -C "$TMP" init -q
git -C "$TMP" config user.email t@t.co
git -C "$TMP" config user.name t
printf 'x\n' > "$TMP/f"
git -C "$TMP" add f
git -C "$TMP" commit -q -m "feat: facturar en un clic"
CLEAN_REF="$(git -C "$TMP" rev-parse HEAD)"

echo "check-commit-hygiene:"

# Sin commits a revisar (base == HEAD) → exit 0.
run_guard "$CLEAN_REF"; assert_exit 0 "sin commits → exit 0"

# Commit limpio con palabra ambigua 'original' (no debe falsear) → exit 0.
printf 'a\n' > "$TMP/f"
git -C "$TMP" commit -q -am "docs: corregir el original de la guía"
run_guard "$CLEAN_REF"; assert_exit 0 "mensaje con 'original' no falsea → exit 0"

# Commit con patrón baneado → exit 1.
printf 'b\n' > "$TMP/f"
git -C "$TMP" commit -q -am "feat: endpoint /api/v1 interno"
run_guard "$CLEAN_REF"; assert_exit 1 "patrón '/api/v1' → exit 1"

# Base ref inexistente → exit 1 (fail-closed).
run_guard "no-existe"; assert_exit 1 "base ref ausente → exit 1"

echo
echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
