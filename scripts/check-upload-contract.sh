#!/usr/bin/env bash
# check-upload-contract.sh — fail-fast si el `UploadClient` del MCP vuelve a
# aceptar el ZIP crudo (`zipBase64`) en vez del lote de extractos contables
# (`cfdis`).
#
# Por qué: FEP extracto-batch S1 movió el parseo del CFDI al MCP local, así el
# ZIP crudo — cuyo XML lleva los campos de firma selloCFD/selloSAT/
# noCertificadoSAT/rfcProvCertif/fechaTimbrado — nunca sale de la máquina. Si
# `src/sat/upload.ts` acepta `zipBase64` de nuevo, esos campos de firma
# transitan la red y la minimización de datos S1 se rompe en silencio.
#
# Chequeo estático puro (sin red, sin auth):
#   - `zipBase64` en upload.ts → contrato crudo retirado (FAIL).
#   - sin `cfdis` (el lote positivo S1) → FAIL (no se puede vaciar/renombrar).
set -euo pipefail

ROOT="${CHECK_UPLOAD_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
UPLOAD_FILE="$ROOT/src/sat/upload.ts"

if [ ! -f "$UPLOAD_FILE" ]; then
  echo "[check-upload-contract] no se puede escanear: falta $UPLOAD_FILE" >&2
  exit 1
fi

fail=0
if grep -qE '\bzipBase64\b' "$UPLOAD_FILE" 2>/dev/null; then
  echo "[check-upload-contract] 'zipBase64' en upload.ts (contrato crudo retirado):" >&2
  grep -nE '\bzipBase64\b' "$UPLOAD_FILE" >&2
  fail=1
fi
if ! grep -qE '\bcfdis\b' "$UPLOAD_FILE" 2>/dev/null; then
  echo "[check-upload-contract] falta el lote 'cfdis' en upload.ts (contrato S1 ausente):" >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo "El MCP debe subir SOLO el lote de extractos ({taxpayerRfc, cfdis:[...]}), nunca el ZIP crudo." >&2
  exit 1
fi

echo "✅ upload contract OK"
