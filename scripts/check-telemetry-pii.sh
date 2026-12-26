#!/usr/bin/env bash
# check-telemetry-pii.sh — fail-fast si la telemetría first-party emite PII:
# material del CSD/FIEL (password/llave) o campos de firma del CFDI.
#
# Por qué: el `.key`/password del CSD y la firma del CFDI (sello/cadena)
# nunca deben salir de la máquina. La telemetría está diseñada "NO PII" (solo
# install-id + session-id + tool + outcome + counts); este guard rompe el build
# si un campo PII aparece en la MISMA línea que un emit( de telemetría.
#
# Análogo de check-warehouse-pii.sh del backend (whitelist), pero al revés:
# acá el PII está PROHIBIDO en el path de telemetría.
set -euo pipefail

ROOT="${CHECK_TELEMETRY_PII_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
SRC="$ROOT/src"

# Material CSD/FIEL + campos de firma del CFDI (los que nunca salen).
PII_NAMES=(
  'password'
  'passPhrase'
  'privateKey'
  'selloCFD'
  'selloSAT'
  'noCertificadoSAT'
  'rfcProvCertif'
  'fechaTimbrado'
  'cadenaOriginal'
  'xmlTimbrado'
  'xmlSellado'
  'xmlBase64'
)

fail=0
for name in "${PII_NAMES[@]}"; do
  # Un campo PII en la misma línea que un emit( de telemetría = fuga.
  hit="$(grep -rnE "\b${name}\b" "$SRC" 2>/dev/null | grep -E '\.emit\(|emit\?\.\(' || true)"
  if [ -n "$hit" ]; then
    echo "[check-telemetry-pii] campo PII '$name' en una línea de telemetría:" >&2
    echo "$hit" >&2
    fail=1
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "La telemetría NO debe emitir material CSD/FIEL ni campos de firma del CFDI." >&2
  exit 1
fi

echo "✅ telemetry PII OK"
