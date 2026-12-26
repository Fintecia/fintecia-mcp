#!/usr/bin/env bash
# Tests del guard check-telemetry-pii.sh: emit sin PII → exit 0; campo PII en
# una línea de emit( → exit 1, sobre un árbol temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-telemetry-pii.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/src"

pass=0
fail=0
assert_exit() {
  local rc=$?
  local expected="$1"; shift
  if [ "$rc" -eq "$expected" ]; then echo "  ✅ $*"; pass=$((pass+1))
  else echo "  ❌ $* (esperaba $expected, obtuvo $rc)"; fail=$((fail+1)); fi
}
run() { CHECK_TELEMETRY_PII_ROOT="$TMP" "$GUARD" >/dev/null 2>&1; }

echo "check-telemetry-pii:"

printf 'deps.emit?.("invoice", { origin: "manual" });\n' > "$TMP/src/x.ts"
run; assert_exit 0 "emit sin PII → exit 0"

printf 'deps.emit?.("invoice", { origin, password });\n' > "$TMP/src/x.ts"
run; assert_exit 1 "emit con password → exit 1"

printf 'deps.emit?.("download_started", { jobId });\n' > "$TMP/src/x.ts"
run; assert_exit 0 "emit con jobId (no PII) → exit 0"

echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
