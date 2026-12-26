#!/usr/bin/env bash
# Tests del guard check-tool-handlers.sh: 1:1 → exit 0; tool sin handler →
# exit 1; handler sin tool → exit 1, sobre un árbol temporal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/check-tool-handlers.sh"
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
run() { CHECK_TOOL_HANDLERS_ROOT="$TMP" "$GUARD" >/dev/null 2>&1; }

echo "check-tool-handlers:"

printf 'export const TOOLS = [{ name: "sat_efos_check" }];\n' > "$TMP/src/tools.ts"
printf 'handlers.set("sat_efos_check", async () => ({}));\n' > "$TMP/src/handlers.ts"
run; assert_exit 0 "tool↔handler 1:1 → exit 0"

printf 'export const TOOLS = [{ name: "sat_efos_check" }, { name: "cfdi_verify" }];\n' > "$TMP/src/tools.ts"
printf 'handlers.set("sat_efos_check", async () => ({}));\n' > "$TMP/src/handlers.ts"
run; assert_exit 1 "tool sin handler → exit 1"

printf 'export const TOOLS = [{ name: "sat_efos_check" }];\n' > "$TMP/src/tools.ts"
printf 'handlers.set("sat_efos_check", async () => ({}));\nhandlers.set("cfdi_verify", async () => ({}));\n' > "$TMP/src/handlers.ts"
run; assert_exit 1 "handler sin tool → exit 1"

echo "Resultado: $pass pasaron, $fail fallaron"
[ "$fail" -eq 0 ]
