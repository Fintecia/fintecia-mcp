#!/usr/bin/env bash
# check-telemetry-events.sh — guard de catálogo de eventos first-party (S9).
#
# Toda la telemetría debe seguir `noun_verb` (snake_case, con al menos un `_`,
# sin prefijo `first_*`) y estar en el catálogo cerrado de eventos. Un evento
# nuevo DEBE agregarse acá; uno mal escrito o no catalogado rompe el build.
# Llamado por `make pre-push` y el job `lint` de CI.
set -euo pipefail

ROOT="${CHECK_TELEMETRY_EVENTS_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
SRC="$ROOT/src"

# Catálogo cerrado noun_verb (FEP #268 S9 agrega los recurring_*).
CATALOG=(
  "auto_download_error"
  "auto_emit_error"
  "auto_emit_skip"
  "cfdi_downloaded"
  "client_created"
  "csd_configured"
  "download_completed"
  "download_started"
  "fiel_configured"
  "invoice_issued"
  "login_completed"
  "login_started"
  "mcp_installed"
  "recurring_deleted"
  "recurring_due_expired"
  "recurring_invoice_created"
  "recurring_paused"
  "sdg_generated"
  "tool_called"
  "upload_completed"
)

fail=0

# Extrae los nombres de evento de `emit?.("x"` / `notify?.("x"` / `emit("x"`.
while IFS= read -r event; do
  [ -z "$event" ] && continue
  # Forma noun_verb: snake_case con al menos un `_`, sin `first_`.
  if ! [[ "$event" =~ ^[a-z][a-z0-9_]*_[a-z0-9_]+$ ]] || [[ "$event" == first_* ]]; then
    echo "[check-telemetry-events] evento mal formado (no noun_verb): $event" >&2
    fail=1
    continue
  fi
  known=0
  for c in "${CATALOG[@]}"; do
    if [ "$event" = "$c" ]; then known=1; break; fi
  done
  if [ "$known" -ne 1 ]; then
    echo "[check-telemetry-events] evento NO catalogado: $event (agregalo al catálogo)" >&2
    fail=1
  fi
done < <(grep -rhoE '(emit|notify)\??\.?\("([a-z0-9_]+)"' "$SRC" 2>/dev/null \
  | sed -E 's/.*"([a-z0-9_]+)"/\1/' | sort -u)

if [ "$fail" -ne 0 ]; then
  echo "La telemetría debe usar solo eventos noun_verb del catálogo cerrado." >&2
  exit 1
fi

echo "✅ telemetry events OK"
