#!/usr/bin/env bash
# check-tool-handlers.sh — fail-fast si un tool (tools.ts) no tiene handler
# (handlers.ts) o viceversa.
#
# Por qué: `server.ts` registra cada tool de `TOOLS` SOLO si hay un handler
# (`runtime.handlers.get(tool.name)`); un tool sin handler se omite EN SILENCIO
# (el mismo gap que check-callable-exports.sh del backend, FEP #56). Y un
# handler sin tool es código muerto: nunca se expone al agente.
#
# Chequea AMBAS direcciones: tool→handler y handler→tool.
set -euo pipefail

ROOT="${CHECK_TOOL_HANDLERS_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
TOOLS_FILE="$ROOT/src/tools.ts"
HANDLERS_FILE="$ROOT/src/handlers.ts"

if [ ! -f "$TOOLS_FILE" ] || [ ! -f "$HANDLERS_FILE" ]; then
  echo "[check-tool-handlers] no se puede escanear: falta tools.ts o handlers.ts" >&2
  exit 1
fi

TMP_TOOLS="$(mktemp)"
TMP_HANDLERS="$(mktemp)"
trap 'rm -f "$TMP_TOOLS" "$TMP_HANDLERS"' EXIT

grep -oE 'name: "[^"]+"' "$TOOLS_FILE" | grep -oE '"[^"]+"$' | tr -d '"' | sort -u > "$TMP_TOOLS"
grep -oE 'handlers\.set\("[^"]+"' "$HANDLERS_FILE" | grep -oE '"[^"]+"$' | tr -d '"' | sort -u > "$TMP_HANDLERS"

fail=0
missing_handler="$(comm -23 "$TMP_TOOLS" "$TMP_HANDLERS")"
missing_tool="$(comm -13 "$TMP_TOOLS" "$TMP_HANDLERS")"

if [ -n "$missing_handler" ]; then
  echo "[check-tool-handlers] tool sin handler (el server lo omite en silencio):" >&2
  echo "$missing_handler" >&2
  fail=1
fi
if [ -n "$missing_tool" ]; then
  echo "[check-tool-handlers] handler sin tool (código muerto, nunca expuesto al agente):" >&2
  echo "$missing_tool" >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo "Agregá el handler (o el tool) que falta para que tool↔handler queden 1:1." >&2
  exit 1
fi

echo "✅ tool↔handler OK"
