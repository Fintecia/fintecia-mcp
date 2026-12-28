#!/usr/bin/env bash
# Tests del guard check-single-source.sh: exit 0 (entry points limpios), exit 1
# (primitivo prohibido en un entry point) y exit 1 (entry point ausente,
# fail-closed), sobre un árbol temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-single-source.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/src/onboard"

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

run_guard() {
  (cd "$TMP" && "$GUARD" >/dev/null 2>&1)
}

echo "check-single-source:"

# Entry points limpios (sin primitivos) → exit 0.
printf '// limpio\n' > "$TMP/src/handlers.ts"
printf '// limpio\n' > "$TMP/src/onboard/server.ts"
run_guard; assert_exit 0 "entry points limpios → exit 0"

# facturar( en un entry point → exit 1.
printf 'facturar(input, deps);\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "facturar( en handlers → exit 1"

# recurringStore.confirm( → exit 1.
printf 'recurringStore.confirm({});\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "recurringStore.confirm( → exit 1"

# setAutoDownloadEnabled( → exit 1.
printf 'setAutoDownloadEnabled("RFC", true);\n' > "$TMP/src/onboard/server.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "setAutoDownloadEnabled( → exit 1"

# .runNow( → exit 1 (auto-descarga, método del controller).
printf 'controller.runNow(rfc);\n' > "$TMP/src/onboard/server.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 ".runNow( → exit 1"

# setAutoDownloadFrequency( → exit 1.
printf 'setAutoDownloadFrequency(12);\n' > "$TMP/src/onboard/server.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "setAutoDownloadFrequency( → exit 1"

# recurring.setAutoEmit( → exit 1 (variante de receptor).
printf 'recurring.setAutoEmit("RFC", true);\n' > "$TMP/src/onboard/server.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "recurring.setAutoEmit( → exit 1"

# deriveClientCandidates( → exit 1.
printf 'deriveClientCandidates(entries);\n' > "$TMP/src/onboard/server.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
run_guard; assert_exit 1 "deriveClientCandidates( → exit 1"

# ── Un solo motor de emisión (FEP #268 S11) ──
mkdir -p "$TMP/src/fin" "$TMP/src/sat/emision"
# facturar( en un archivo no permitido (autoEmitRun.ts) → exit 1.
printf 'facturar(input, deps);\n' > "$TMP/src/fin/autoEmitRun.ts"
printf '// limpio\n' > "$TMP/src/handlers.ts"
printf '// limpio\n' > "$TMP/src/onboard/server.ts"
run_guard; assert_exit 1 "facturar( en autoEmitRun.ts → exit 1 (un solo motor)"

# facturar( SOLO permitido en emitirFactura.ts → exit 0.
printf 'facturar(input, deps);\n' > "$TMP/src/sat/emision/emitirFactura.ts"
printf '// limpio\n' > "$TMP/src/fin/autoEmitRun.ts"
run_guard; assert_exit 0 "facturar( en emitirFactura.ts → permitido"

# Entry point ausente → exit 1 (fail-closed).
rm -f "$TMP/src/handlers.ts"
printf '// limpio\n' > "$TMP/src/onboard/server.ts"
run_guard; assert_exit 1 "entry point ausente → exit 1 (fail-closed)"

echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
