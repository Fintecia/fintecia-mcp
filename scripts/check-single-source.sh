#!/usr/bin/env bash
# check-single-source.sh — fail-fast si la orquestación de un dominio se
# re-implementa en un entry point en vez de reusar su función compartida.
#
# Dominios (primitivo de bajo nivel prohibido en entry points → función única):
#   - emision:      facturar(                          → emitirFactura() / autoEmitRun()
#   - recurrentes:  recurringStore.confirm/ignore/setAutoEmit → recurringAction()
#   - auto-descarga: .runNow(/setAutoDownload*          → autoDownloadAction()
#   - candidatos:   deriveClientCandidates(             → derivarCandidatos() (con dedupe)
#
# Llamado por `make pre-push` y el job `lint` de CI. Si un entry point vuelve a
# llamar el primitivo de bajo nivel, el build rompe (nunca "falla abierto").
#
# Limitación (revisión humana, como en mvp): el grep matchea RECEPTORES
# literales; un alias (`const s = recurringStore; s.confirm(...)`) lo evade.
# No es chequeable estáticamente en bash — se re-chequea en cada MR que toque
# la zona.

set -euo pipefail

ENTRY_POINTS=(
  "src/handlers.ts"
  "src/onboard/server.ts"
)

# Formato "label|regex" (el regex puede contener `|` de alternancia; el split
# es sobre el PRIMER `|`). Regex ERE que matchea el primitivo prohibido.
CHECKS=(
  "emision|\bfacturar[[:space:]]*\("
  "recurrentes|\b(recurringStore|recurring)\.(confirm|ignore|setAutoEmit)[[:space:]]*\("
  "auto-descarga|\.runNow[[:space:]]*\(|setAutoDownload(Enabled|Frequency)[[:space:]]*\("
  "candidatos|\bderiveClientCandidates[[:space:]]*\("
)

fail=0
for file in "${ENTRY_POINTS[@]}"; do
  if [ ! -f "$file" ]; then
    # Fail CLOSED: si el entry point fue renombrado/movido, no se puede verificar.
    echo "[check-single-source] entry point no encontrado: $file" >&2
    fail=1
    continue
  fi
  for check in "${CHECKS[@]}"; do
    label="${check%%|*}"
    regex="${check#*|}"
    matches=$(grep -nE "$regex" "$file" 2>/dev/null || true)
    if [ -n "$matches" ]; then
      echo "[check-single-source] $label: primitivo prohibido en $file (entry point):" >&2
      echo "$matches" >&2
      fail=1
    fi
  done
done

# ── Un solo motor de emisión (FEP #268 S11) ──
# `facturar(` (emisión de bajo nivel) SOLO puede vivir en `facturar.ts` (la
# definición) y en `emitirFactura.ts` (la orquestación única post-timbrado).
# Cualquier otro archivo que lo llame rompe el build (motor viejo FEP #251
# retirado). Esto cubre también `autoEmitRun.ts`, que ya no emite directo.
UN_SOLO_MOTOR_ALLOW=(
  "src/sat/emision/facturar.ts"
  "src/sat/emision/emitirFactura.ts"
)
if [ -d "./src" ]; then
  while IFS= read -r -d '' f; do
    rel="${f#./}"
    allowed=0
    for a in "${UN_SOLO_MOTOR_ALLOW[@]}"; do
      if [ "$rel" = "$a" ]; then allowed=1; break; fi
    done
    [ "$allowed" -eq 1 ] && continue
    # Solo LÍNEAS DE CÓDIGO (no comentarios //, /* ni *).
    hits=$(grep -nE '\bfacturar[[:space:]]*\(' "$f" 2>/dev/null | grep -vE ':[[:space:]]*(//|\*|/\*)' || true)
    if [ -n "$hits" ]; then
      echo "[check-single-source] un-solo-motor: facturar( prohibido fuera de emitirFactura.ts en $rel:" >&2
      echo "$hits" >&2
      fail=1
    fi
  done < <(find ./src -type f -name '*.ts' -print0)
fi

if [ "$fail" -ne 0 ]; then
  echo "Reusá la función compartida del dominio en vez de re-implementar la orquestación." >&2
  exit 1
fi

echo "✅ single-source OK"
