#!/usr/bin/env bash
# Tests del guard check-telemetry-events.sh: evento noun_verb catalogado → 0;
# evento mal formado o no catalogado → 1. Sobre un árbol temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-telemetry-events.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/src"
export CHECK_TELEMETRY_EVENTS_ROOT="$TMP"

pass=0
fail=0

assert_exit() {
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

echo "check-telemetry-events:"

# Evento catalogado noun_verb → exit 0.
printf 'deps.emit?.("recurring_invoice_created", { id });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 0 "evento catalogado → exit 0"

# Evento no catalogado → exit 1.
printf 'deps.emit?.("recurring_created", {});\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "evento no catalogado → exit 1"

# Evento sin `_` (no noun_verb) → exit 1.
printf 'deps.emit?.("created", {});\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "evento sin guion bajo → exit 1"

# Prefijo first_ (prohibido #264) → exit 1.
printf 'deps.emit?.("first_invoice", {});\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "evento first_* → exit 1"

# notify? también se cataloga.
printf 'deps.notify?.("recurring_due_expired", { id });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 0 "notify catalogado → exit 0"

# Campo data válido + enum origin dentro de dominio → exit 0.
printf 'deps.emit?.("invoice_issued", { origin: "manual", is_new_receptor: true });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 0 "data con origin manual → exit 0"

# Campo data fuera del schema del evento → exit 1.
printf 'deps.emit?.("invoice_issued", { origin: "manual", typo_field: 1 });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "campo data no permitido → exit 1"

# Enum origin fuera de dominio → exit 1.
printf 'deps.emit?.("invoice_issued", { origin: "quarterly", is_new_receptor: true });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "origin fuera de dominio → exit 1"

# Evento sin schema declarado llevando data → exit 1.
printf 'deps.emit?.("login_started", { foo: 1 });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "evento sin schema con data → exit 1"

# Evento sin data (emit sin objeto) → exit 0 (data opcional).
printf 'deps.emit?.("login_started");\n' > "$TMP/src/a.ts"
run_guard; assert_exit 0 "evento sin data → exit 0"

# Enum origin fuera de dominio con MAYÚSCULA → exit 1 (no debe saltarse el chequeo).
printf 'deps.emit?.("invoice_issued", { origin: "Manual", is_new_receptor: true });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "origin con mayúscula fuera de dominio → exit 1"

# Enum origin fuera de dominio con DÍGITO → exit 1.
printf 'deps.emit?.("invoice_issued", { origin: "auto2", is_new_receptor: true });\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "origin con dígito fuera de dominio → exit 1"

# Llamada emit MULTI-LÍNEA con campo no permitido → exit 1 (el guard debe validarla).
printf 'deps.emit?.("invoice_issued", {\n  origin: "manual",\n  typo_field: 1,\n});\n' > "$TMP/src/a.ts"
run_guard; assert_exit 1 "emit multi-línea con campo no permitido → exit 1"

# Llamada emit MULTI-LÍNEA con data válida → exit 0.
printf 'deps.emit?.("invoice_issued", {\n  origin: "manual",\n  is_new_receptor: true,\n});\n' > "$TMP/src/a.ts"
run_guard; assert_exit 0 "emit multi-línea con data válida → exit 0"

echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
