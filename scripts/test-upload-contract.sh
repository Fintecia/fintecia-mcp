#!/usr/bin/env bash
# Tests del guard check-upload-contract.sh: contrato S1 (cfdis, sin zipBase64)
# → exit 0; zipBase64 → exit 1; sin cfdis → exit 1, sobre un árbol temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-upload-contract.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/src/sat"

pass=0
fail=0
assert_exit() {
  local rc=$?
  local expected="$1"; shift
  if [ "$rc" -eq "$expected" ]; then echo "  ✅ $*"; pass=$((pass+1))
  else echo "  ❌ $* (esperaba $expected, obtuvo $rc)"; fail=$((fail+1)); fi
}
run() { CHECK_UPLOAD_ROOT="$TMP" "$GUARD" >/dev/null 2>&1; }

echo "check-upload-contract:"

printf 'export interface UploadExtractos { taxpayerRfc: string; cfdis: unknown[]; }\n' > "$TMP/src/sat/upload.ts"
run; assert_exit 0 "cfdis presente, sin zipBase64 → exit 0"

printf 'export interface UploadZip { taxpayerRfc: string; zipBase64: string; }\nexport interface UploadExtractos { taxpayerRfc: string; cfdis: unknown[]; }\n' > "$TMP/src/sat/upload.ts"
run; assert_exit 1 "zipBase64 presente → exit 1"

printf 'export interface UploadExtractos { taxpayerRfc: string; }\n' > "$TMP/src/sat/upload.ts"
run; assert_exit 1 "sin cfdis → exit 1"

echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
