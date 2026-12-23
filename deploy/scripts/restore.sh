#!/bin/sh
# Restore a backup archive into a BiliMind data root. Stop the instance first (see the runbook).
# Steps: verify sha256 -> unpack to staging -> PRAGMA integrity_check -> snapshot current data to
# <data dir>/backups/pre-restore-<stamp>/ -> install restored data -> check the installed copy.
# Secrets not in the archive (auth.json, keys.json, master.key) stay as they are in the data root.
# The live acceptance log (logs/acceptance.jsonl) is kept, not rolled back; the archive's log is used only
# when the data root has none. Usage: restore.sh <backup.tar.gz> [--data-dir DIR]
. "$(dirname "$0")/common.sh"

ARCHIVE=""
DATA_DIR="${BILIMIND_DATA_DIR:-/data}"
while [ $# -gt 0 ]; do
  case "$1" in
    --data-dir) [ $# -ge 2 ] || die "--data-dir needs a value"; DATA_DIR="$2"; shift 2 ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) [ -z "$ARCHIVE" ] || die "only one archive can be restored at a time"; ARCHIVE="$1"; shift ;;
  esac
done
[ -n "$ARCHIVE" ] || die "usage: restore.sh <backup.tar.gz> [--data-dir DIR]"
[ -f "$ARCHIVE" ] || die "archive not found: $ARCHIVE"
case "$ARCHIVE" in /*) ;; *) ARCHIVE="$(pwd)/$ARCHIVE" ;; esac
export BILIMIND_DATA_DIR="$DATA_DIR"

# 1. Checksum, when the archive ships one. Compare against the file hash, not the name inside .sha256
#    (a copied or renamed archive still verifies).
if [ -f "$ARCHIVE.sha256" ]; then
  expected=$(awk '{print $1}' "$ARCHIVE.sha256" | head -n 1)
  actual=$(sha256sum "$ARCHIVE" | awk '{print $1}')
  if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
    die "checksum mismatch: $ARCHIVE"
  fi
  log "checksum ok: $(basename "$ARCHIVE")"
else
  log "warning: no $(basename "$ARCHIVE").sha256 next to the archive; skipping checksum"
fi

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK=$(mktemp -d)
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT HUP INT TERM

# 2. Unpack to staging and validate before touching the live data root.
mkdir -p "$WORK/payload"
tar -C "$WORK/payload" -xzf "$ARCHIVE" || die "cannot unpack $ARCHIVE"
[ -f "$WORK/payload/companion.db" ] || die "archive has no companion.db"
CHECK=$(node "$OPS_DIR/sqlite-tool.mjs" check "$WORK/payload/companion.db" 2>&1) \
  || die "backup failed integrity_check: $CHECK"
log "backup verified: $CHECK"

# 3. Refuse to swap the data root while a process holds the database open.
if [ -f "$DATA_DIR/companion.db" ] && command -v fuser >/dev/null 2>&1; then
  if fuser "$DATA_DIR/companion.db" >/dev/null 2>&1; then
    die "companion.db is in use; stop the instance before restoring"
  fi
fi

# 4. Snapshot the previous business data so this step can itself be undone. The acceptance log is the live
#    append-only record of the instance: it stays in place (a copy goes into the snapshot) because the backup
#    archive was packaged before `backup:full:ok` was written, so rolling logs back would always drop it.
mkdir -p "$DATA_DIR"
SAVE="$DATA_DIR/backups/pre-restore-$STAMP"
mkdir -p "$SAVE"
for item in companion.db companion.db-wal companion.db-shm files config; do
  if [ -e "$DATA_DIR/$item" ]; then mv "$DATA_DIR/$item" "$SAVE/$item"; fi
done
if [ -d "$DATA_DIR/logs" ]; then cp -Rp "$DATA_DIR/logs" "$SAVE/logs"; fi

# 5. Install the archive: business data always; the archive's logs only into a data root that has no live
# log (a fresh environment); secrets only when the archive carries them, so a default backup restored into
# the same environment keeps the existing auth.json and keys.json.
cp -p "$WORK/payload/companion.db" "$DATA_DIR/companion.db"
for dir in files config; do
  if [ -d "$WORK/payload/$dir" ]; then cp -Rp "$WORK/payload/$dir" "$DATA_DIR/$dir"; fi
done
if [ ! -e "$DATA_DIR/logs/acceptance.jsonl" ] && [ -d "$WORK/payload/logs" ]; then
  rm -rf "$DATA_DIR/logs"
  cp -Rp "$WORK/payload/logs" "$DATA_DIR/logs"
fi
for file in auth.json keys.json; do
  if [ -f "$WORK/payload/$file" ]; then
    if [ -f "$DATA_DIR/$file" ]; then mv "$DATA_DIR/$file" "$SAVE/$file"; fi
    cp -p "$WORK/payload/$file" "$DATA_DIR/$file"
  fi
done

# 6. Check the installed copy and record the event.
FINAL=$(node "$OPS_DIR/sqlite-tool.mjs" check "$DATA_DIR/companion.db" 2>&1) \
  || die "restored database failed integrity_check: $FINAL (previous data is in $SAVE)"
log_event restore full ok "$(basename "$ARCHIVE")"
log "restore ok; previous data kept in $SAVE"
printf '%s\n' "$FINAL"
