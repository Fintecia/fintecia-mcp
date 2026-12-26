#!/usr/bin/env bash
# check-recurring-single-source.sh — fail-fast si la orquestación de acciones
# recurrentes (confirm/ignore/toggle-autoEmit/edit) se re-implementa en un
# entry point en vez de reusar `recurringAction()`.
#
# Por qué: las mutaciones del store recurrente estaban DUPLICADAS en el tool
# `fintecia_facturas_recurrentes` (handlers.ts) y en `/api/recurring-action`
# (onboard/server.ts), y derivaron: el tool no tenía `toggle-autoEmit` ni
# `edit`. `recurringAction()` (src/fin/recurringAction.ts) es la única fuente.
#
# Regla: un entry point (tool MCP o endpoint HTTP) NUNCA llama directo a
# `recurringStore.confirm/ignore/setAutoEmit`. Solo `recurringAction()` lo hace.
#
# Llamado por `make pre-push` y el job `lint` de CI.

set -euo pipefail

ENTRY_POINTS=(
  "src/handlers.ts"
  "src/onboard/server.ts"
)

fail=0
for file in "${ENTRY_POINTS[@]}"; do
  if [ ! -f "$file" ]; then
    # Fail CLOSED: si el entry point fue renombrado/movido, no se puede verificar
    # la invariante — rompé el build en vez de saltar en silencio.
    echo "[check-recurring-single-source] entry point no encontrado: $file" >&2
    fail=1
    continue
  fi
  matches=$(grep -nE '\b(recurringStore|recurring)\.(confirm|ignore|setAutoEmit)[[:space:]]*\(' "$file" 2>/dev/null || true)
  if [ -n "$matches" ]; then
    echo "[check-recurring-single-source] mutación directa del store recurrente en $file (entry point):" >&2
    echo "$matches" >&2
    fail=1
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "Reusá recurringAction() en vez de mutar el store recurrente directo desde un entry point." >&2
  exit 1
fi

echo "✅ recurring single-source OK"
