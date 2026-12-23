#!/bin/sh
# Roll the stack back to a previous image tag and, when given, restore a pre-upgrade backup first.
# Run from the repository checkout (or set COMPOSE_DIR). The previous image must exist locally as
# bilimind-web:<tag>; tag release images instead of overwriting "local". On success .env is updated
# so the next `docker compose up` stays on the rolled-back tag.
# Usage: rollback.sh --to-image <tag> [--restore <archive inside container>] [--service bilimind]
#   --restore  path inside the data volume, e.g. /data/backups/bilimind-backup-20261223T101500Z.tar.gz
# Env: COMPOSE_DIR (default: repo root above this script), SERVICE (default: bilimind)
set -eu
# Git Bash would rewrite container paths like /app/ops/restore.sh; keep them literal (no-op elsewhere).
export MSYS_NO_PATHCONV=1

OPS_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
COMPOSE_DIR="${COMPOSE_DIR:-$OPS_DIR/../..}"
COMPOSE_FILE="${COMPOSE_FILE:-$COMPOSE_DIR/docker-compose.yml}"
SERVICE="${SERVICE:-bilimind}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

TO_TAG=""
RESTORE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --to-image) [ $# -ge 2 ] || die "--to-image needs a tag"; TO_TAG="$2"; shift 2 ;;
    --restore) [ $# -ge 2 ] || die "--restore needs an archive path"; RESTORE="$2"; shift 2 ;;
    --service) [ $# -ge 2 ] || die "--service needs a name"; SERVICE="$2"; shift 2 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done
[ -n "$TO_TAG" ] || die "--to-image <tag> is required (previous image: bilimind-web:<tag>)"
[ -f "$COMPOSE_FILE" ] || die "docker-compose.yml not found at $COMPOSE_FILE (run from the repo or set COMPOSE_DIR)"
command -v docker >/dev/null 2>&1 || die "docker is not on PATH"
docker image inspect "bilimind-web:$TO_TAG" >/dev/null 2>&1 || die "image bilimind-web:$TO_TAG not found locally"

# Git Bash paths are POSIX; docker.exe (run with MSYS_NO_PATHCONV=1 above) needs Windows paths for -f/project-dir.
if command -v cygpath >/dev/null 2>&1; then
  COMPOSE_DIR_ARG=$(cygpath -w "$COMPOSE_DIR")
  COMPOSE_FILE_ARG=$(cygpath -w "$COMPOSE_FILE")
else
  COMPOSE_DIR_ARG="$COMPOSE_DIR"
  COMPOSE_FILE_ARG="$COMPOSE_FILE"
fi

compose() { docker compose --project-directory "$COMPOSE_DIR_ARG" -f "$COMPOSE_FILE_ARG" "$@"; }

log "stopping $SERVICE"
compose stop "$SERVICE" || die "could not stop $SERVICE"

if [ -n "$RESTORE" ]; then
  log "restoring $RESTORE into the data volume"
  # restore.sh only edits /data; run it from the rollback image's ops scripts.
  BILIMIND_IMAGE_TAG="$TO_TAG" compose run --rm --no-deps -T --entrypoint /app/ops/restore.sh "$SERVICE" "$RESTORE" \
    || die "restore failed; $SERVICE is stopped, inspect before starting it again"
fi

log "starting $SERVICE with bilimind-web:$TO_TAG"
BILIMIND_IMAGE_TAG="$TO_TAG" compose up -d --no-build --no-deps "$SERVICE" \
  || die "could not start $SERVICE with bilimind-web:$TO_TAG"

i=0
until compose exec -T "$SERVICE" node -e "fetch('http://127.0.0.1:' + (process.env.BILIMIND_PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    die "$SERVICE did not answer /api/health within 60s; check: docker compose --project-directory $COMPOSE_DIR logs $SERVICE"
  fi
  sleep 2
done

if [ -f "$COMPOSE_DIR/.env" ] && grep -q '^BILIMIND_IMAGE_TAG=' "$COMPOSE_DIR/.env"; then
  tmp="$COMPOSE_DIR/.env.tmp.$$"
  sed "s/^BILIMIND_IMAGE_TAG=.*/BILIMIND_IMAGE_TAG=$TO_TAG/" "$COMPOSE_DIR/.env" > "$tmp" && mv "$tmp" "$COMPOSE_DIR/.env"
  log "updated BILIMIND_IMAGE_TAG=$TO_TAG in $COMPOSE_DIR/.env"
fi

log "rollback ok: $SERVICE is running bilimind-web:$TO_TAG with /api/health green"
