#!/usr/bin/env bash
# check-telemetry-events.sh — guard de catálogo de eventos first-party (S9).
#
# Toda la telemetría debe seguir `noun_verb` (snake_case, con al menos un `_`,
# sin prefijo `first_*`) y estar en el catálogo cerrado de eventos. Un evento
# nuevo DEBE agregarse acá; uno mal escrito o no catalogado rompe el build.
# Además valida los campos `data` por evento (schema cerrado) y los valores de
# los campos enumerados (p.ej. `origin` ∈ manual|recurring|auto).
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

# Schema cerrado de campos `data` por evento. Un campo fuera de este
# schema (typo, campo nuevo no declarado) rompe el build. Los eventos sin
# entrada acá NO pueden llevar data.
declare -A DATA_FIELDS=(
  [invoice_issued]="origin is_new_receptor"
  [tool_called]="tool outcome durationMs"
  [recurring_due_expired]="id nextDueDate"
  [auto_emit_skip]="id reason"
  [auto_emit_error]="id error"
  [auto_download_error]="error"
  [download_started]="jobId"
  [download_completed]="jobId packages"
  [cfdi_downloaded]="jobId"
  [upload_completed]="jobId accepted rejected cfdiCount"
  [recurring_invoice_created]="id"
  [recurring_paused]="id"
  [recurring_deleted]="id"
)

# Valores válidos de los campos enumerados (data.<campo>).
declare -A ENUMS=(
  [origin]="manual recurring auto"
  [outcome]="success error"
  [reason]="no_regimen no_prefill"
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

# Valida los campos `data` por evento: extrae el objeto literal que sigue al
# evento, chequea que cada campo esté en el schema del evento y que los valores
# enumerados estén dentro de su dominio.
#
# `grep -z` lee cada archivo completo (registros separados por NUL), así una
# llamada emit/notify cuyo objeto data ocupa VARIAS LÍNEAS también se valida
# (una llamada formateada por prettier no debe evadir el guard).
while IFS= read -r -d '' call; do
  # Colapsa newlines a espacios: la llamada queda en una sola línea lógica.
  line="$(printf '%s' "$call" | tr '\n' ' ')"
  # Sin objeto data (`{`) → data opcional, no hay nada que validar.
  case "$line" in
    *'{'*) ;;
    *) continue ;;
  esac
  # El nombre del evento es la PRIMERA cadena entre comillas (la llamada),
  # no la última (que puede ser un valor data como `reason: "no_prefill"`).
  event="$(printf '%s' "$line" | sed -E 's/^[^"]*"([a-z0-9_]+)".*/\1/')"
  # Objeto literal data entre `{` y `}` (sin llaves anidadas en el código actual).
  data="$(printf '%s' "$line" | sed -E 's/.*\{([^}]*)\}.*/\1/')"
  allowed="${DATA_FIELDS[$event]:-}"
  if [ -z "$allowed" ]; then
    echo "[check-telemetry-events] evento '$event' lleva data pero no tiene schema declarado" >&2
    echo "  $line" >&2
    fail=1
    continue
  fi
  # Recorre los campos separados por coma.
  IFS=',' read -ra fields <<< "$data"
  for f in "${fields[@]}"; do
    # Trim solo whitespace (NO xargs: xargs come las comillas dobles y rompe la
    # detección de valores enum inline como `reason: "no_prefill"`).
    f="$(printf '%s' "$f" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')"
    [ -z "$f" ] && continue
    name="$(printf '%s' "$f" | sed -E 's/^([A-Za-z0-9_]+)[[:space:]]*:.*/\1/')"
    # Campo enum inline: `campo: "valor"` → valida el valor literal. Captura
    # CUALQUIER cadena entre comillas ([^"]+), no solo [a-z_]+: un valor fuera
    # de dominio con mayúsculas/dígitos/guiones (p.ej. `"Manual"` o `"auto2"`)
    # debe caer en el chequeo de dominio, no saltárselo.
    enum_val="$(printf '%s' "$f" | sed -nE 's/^[A-Za-z0-9_]+[[:space:]]*:[[:space:]]*"([^"]+)"[[:space:]]*$/\1/p')"
    # Pertenece al schema del evento.
    found=0
    for a in $allowed; do
      if [ "$name" = "$a" ]; then found=1; break; fi
    done
    if [ "$found" -ne 1 ]; then
      echo "[check-telemetry-events] campo data '$name' no permitido en '$event' (schema: $allowed)" >&2
      echo "  $line" >&2
      fail=1
    fi
    # Valor enumerado fuera de dominio.
    if [ -n "$enum_val" ] && [ -n "${ENUMS[$name]:-}" ]; then
      ok=0
      for v in ${ENUMS[$name]}; do
        if [ "$enum_val" = "$v" ]; then ok=1; break; fi
      done
      if [ "$ok" -ne 1 ]; then
        echo "[check-telemetry-events] valor '$enum_val' fuera de dominio para '$name' (∈ ${ENUMS[$name]})" >&2
        echo "  $line" >&2
        fail=1
      fi
    fi
  done
done < <(grep -rhozE '(emit|notify)\??\.?\("[a-z0-9_]+"[[:space:]]*,[[:space:]]*\{[^}]*\}' "$SRC" 2>/dev/null)

if [ "$fail" -ne 0 ]; then
  echo "La telemetría debe usar solo eventos noun_verb del catálogo cerrado con campos data válidos." >&2
  exit 1
fi

echo "✅ telemetry events OK"
