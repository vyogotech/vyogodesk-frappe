#!/bin/sh
set -eu

CONFIG_PATH="${FRAPPE_CONFIG_PATH:-/usr/share/nginx/html/config.json}"
RAW_BACKEND_URL="${BACKEND_URL:-}"
RAW_LOCK="${LOCK_BACKEND_URL:-false}"

escape_json() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\r\n'
}

ESCAPED_URL="$(escape_json "$RAW_BACKEND_URL")"

case "$RAW_LOCK" in
  true|TRUE|1)
    LOCK_JSON="true"
    ;;
  *)
    LOCK_JSON="false"
    ;;
esac

cat > "$CONFIG_PATH" <<EOF
{
  "backendUrl": "${ESCAPED_URL}",
  "lockBackendUrl": ${LOCK_JSON}
}
EOF
