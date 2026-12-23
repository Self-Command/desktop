# Shared helpers for the BiliMind ops scripts (POSIX sh; runs on the host and in node:24-bookworm-slim).
set -eu

OPS_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP_MAIN="${BILIMIND_MAIN:-$OPS_DIR/../main.cjs}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

# Record an event in the instance's local acceptance log through the host CLI.
# Usage: log_event <backup|restore> <action> <ok|error|blocked> [message]
log_event() {
  event_kind="$1"; event_action="$2"; event_outcome="$3"; event_message="${4:-}"
  if [ ! -f "$APP_MAIN" ]; then
    log "warning: $APP_MAIN not found; $event_kind $event_action $event_outcome not recorded"
    return 0
  fi
  if [ -n "$event_message" ]; then
    node "$APP_MAIN" --log-event "$event_kind" "$event_action" "$event_outcome" "$event_message" >/dev/null 2>&1 \
      || log "warning: could not record $event_kind $event_action $event_outcome"
  else
    node "$APP_MAIN" --log-event "$event_kind" "$event_action" "$event_outcome" >/dev/null 2>&1 \
      || log "warning: could not record $event_kind $event_action $event_outcome"
  fi
}
