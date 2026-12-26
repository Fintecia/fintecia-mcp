#!/usr/bin/env bash
# check-emision-single-source.sh — fail-fast si la orquestación de emisión se
# re-implementa en un entry point en vez de reusar `emitirFactura()`.
#
# Por qué: la orquestación "facturar en un clic" (folio → idempotencia →
# facturar → evento → PDF → email → upload) debe vivir UNA vez en
# `src/sat/emision/emitirFactura.ts`. Antes estaba DUPLICADA en el tool
# `cfdi_emitir` (handlers.ts) y en `/api/emitir` (onboard/server.ts); la copia
# de la webapp se salteó el foliado → CFDI con `Serie="" Folio=""` (bug
# reportado por el PAC Cefidia, dic-2026).
#
# Regla: el primitivo de bajo nivel `facturar(` NO puede llamarse desde un entry
# point (tool MCP o endpoint HTTP de la webapp). Solo lo llaman:
#   - emitirFactura.ts  (orquestación compartida de emisión manual)
#   - autoEmitRun.ts    (auto-emisión de recurrentes, otro flujo)
#
# Llamado por `make pre-push` y por el job `lint` de CI. Cuando aparezca un
# nuevo orquestador sancionado (no un entry point), NO se agrega acá: se agrega
# como excepción solo si llama facturar() fuera de emitirFactura/autoEmitRun.

set -euo pipefail

# Entry points de emisión manual: NUNCA deben llamar facturar( directo.
ENTRY_POINTS=(
  "src/handlers.ts"
  "src/onboard/server.ts"
)

fail=0
for file in "${ENTRY_POINTS[@]}"; do
  if [ ! -f "$file" ]; then continue; fi
  matches=$(grep -nE '\bfacturar[[:space:]]*\(' "$file" 2>/dev/null || true)
  if [ -n "$matches" ]; then
    echo "[check-emision-single-source] facturar( en $file (entry point):" >&2
    echo "$matches" >&2
    fail=1
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "Reusá emitirFactura() en vez de llamar facturar() directo desde un entry point." >&2
  exit 1
fi

echo "✅ emision single-source OK"
