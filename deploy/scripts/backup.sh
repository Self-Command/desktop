#!/bin/sh
# Consistent backup of a BiliMind data root: companion.db (VACUUM INTO snapshot) + files/ + config/ + logs/ + manifest.json.
# Secrets (auth.json, keys.json) are left out unless --include-secrets; master.key is never included.
# Archives beyond --keep N are pruned only after a successful run.
# Usage: backup.sh [--data-dir DIR] [--backup-dir DIR] [--keep N] [--include-secrets]
# Env: BILIMIND_DATA_DIR (/data), BILIMIND_BACKUP_DIR (<data dir>/backups), BILIMIND_BACKUP_KEEP (7)
. "$(dirname "$0")/common.sh"

DATA_DIR="${BILIMIND_DATA_DIR:-/data}"
BACKUP_DIR="${BILIMIND_BACKUP_DIR:-}"
KEEP="${BILIMIND_BACKUP_KEEP:-7}"
SECRETS=0

while [ $# -gt 0 ]; do
  case "$1" in
    --data-dir) [ $# -ge 2 ] || die "--data-dir needs a value"; DATA_DIR="$2"; shift 2 ;;
    --backup-dir) [ $# -ge 2 ] || die "--backup-dir needs a value"; BACKUP_DIR="$2"; shift 2 ;;
    --keep) [ $# -ge 2 ] || die "--keep needs a value"; KEEP="$2"; shift 2 ;;
    --include-secrets) SECRETS=1; shift ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

case "$KEEP" in ''|*[!0-9]*) die "--keep must be a positive integer" ;; esac
[ "$KEEP" -ge 1 ] || die "--keep must be at least 1"
[ -d "$DATA_DIR" ] || die "data dir not found: $DATA_DIR"
DATA_DIR=$(CDPATH= cd -- "$DATA_DIR" && pwd)
[ -f "$DATA_DIR/companion.db" ] || die "no companion.db in $DATA_DIR (start the instance once first)"
[ -n "$BACKUP_DIR" ] || BACKUP_DIR="$DATA_DIR/backups"
export BILIMIND_DATA_DIR="$DATA_DIR"

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="bilimind-backup-$STAMP"
WORK="$BACKUP_DIR/.work-$STAMP"
mkdir -p "$BACKUP_DIR" "$WORK/payload"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT HUP INT TERM

fail() {
  log "backup failed: $*"
  log_event backup full error "$*"
  exit 1
}

# 1. Snapshot SQLite online (WAL-safe) and verify the snapshot before it ships.
node "$OPS_DIR/sqlite-tool.mjs" snapshot "$DATA_DIR/companion.db" "$WORK/payload/companion.db" >/dev/null \
  || fail "VACUUM INTO failed"
CHECK=$(node "$OPS_DIR/sqlite-tool.mjs" check "$WORK/payload/companion.db") \
  || fail "snapshot failed integrity_check: ${CHECK:-unknown}"

# 2. Copy the file-based parts of the data root.
for dir in files config logs; do
  if [ -d "$DATA_DIR/$dir" ]; then cp -Rp "$DATA_DIR/$dir" "$WORK/payload/$dir"; fi
done

# 3. Secrets are excluded by default. master.key is never packaged: keep it in a password manager.
if [ "$SECRETS" = "1" ]; then
  for file in auth.json keys.json; do
    if [ -f "$DATA_DIR/$file" ]; then cp -p "$DATA_DIR/$file" "$WORK/payload/$file"; fi
  done
fi

node "$OPS_DIR/sqlite-tool.mjs" manifest "$WORK/payload/companion.db" "$WORK/payload/manifest.json" "$SECRETS" >/dev/null \
  || fail "could not write manifest.json"

# 4. Package atomically: archive + checksum in the work dir, then rename into place.
tar -C "$WORK/payload" -czf "$WORK/$NAME.tar.gz" . || fail "tar failed"
( cd "$WORK" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256" ) || fail "sha256sum failed"
mv "$WORK/$NAME.tar.gz" "$BACKUP_DIR/$NAME.tar.gz" || fail "could not move archive into $BACKUP_DIR"
mv "$WORK/$NAME.tar.gz.sha256" "$BACKUP_DIR/$NAME.tar.gz.sha256" || fail "could not move checksum into $BACKUP_DIR"

# 5. Retention: keep the newest N archives.
ls -1 "$BACKUP_DIR"/bilimind-backup-*.tar.gz 2>/dev/null | sort -r | awk -v keep="$KEEP" 'NR > keep' | while IFS= read -r old; do
  rm -f "$old" "$old.sha256"
  log "pruned old backup: $(basename "$old")"
done

log_event backup full ok "$NAME.tar.gz"
log "backup ok (secrets_included=$SECRETS, integrity=ok)"
printf '%s\n' "$BACKUP_DIR/$NAME.tar.gz"
