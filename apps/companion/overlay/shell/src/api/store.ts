// The local database. One table of JSON rows per the SPA's collections rather than a column per field: the rows are
// the wire shape already, one person's data fits in memory, and the planner and readiness work on arrays anyway.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Row = Record<string, any> & { id: string }

export const COLLECTIONS = ['goals', 'subjects', 'slots', 'sessions', 'items', 'topics', 'deadlines', 'cards', 'plan-tasks', 'signals', 'connections', 'checks'] as const
export type Collection = (typeof COLLECTIONS)[number]

export type RecordKind = 'course' | 'node' | 'block' | 'assessment' | 'attempt' | 'revision' | 'annotation' | 'attachment' | 'review'
export type Rec = Record<string, any> & { id: number }
export type Raw = Record<string, any>

/** ISO 8601 in UTC, to the second, as the hosted API sends every time. */
export const wireTime = (at: number | string): string =>
  new Date(at).toISOString().replace(/\.\d+Z$/, '+00:00')

export type Store = ReturnType<typeof openStore>

/** Schema changes are numbered with SQLite's `PRAGMA user_version` and applied in order, one transaction each. */
export interface Migration {
  version: number
  name: string
  up(db: DatabaseSync): void
}

export class SchemaTooNewError extends Error {
  readonly code = 'schema_newer'
  readonly hint = 'Start the previous version of BiliMind with this data, or restore a backup made with this version.'
  constructor(readonly found: number, readonly supported: number) {
    super(`This database uses schema version ${found}, but this build supports up to ${supported}.`)
    this.name = 'SchemaTooNewError'
  }
}

export class MigrationFailedError extends Error {
  readonly code = 'migration_failed'
  readonly hint = 'The database was left at its previous schema version with its data unchanged. Start the previous version, or restore the pre-migration snapshot or an upgrade backup.'
  constructor(readonly version: number, readonly migrationName: string, readonly from: number, cause: unknown) {
    super(`Schema migration to version ${version} (${migrationName}) failed: ${cause instanceof Error ? cause.message : String(cause)}`)
    this.name = 'MigrationFailedError'
    this.cause = cause
  }
}

// Version 1 is the original schema, so an unversioned (user_version 0) data root from an earlier build migrates into it.
const BASELINE_SQL = `
    CREATE TABLE IF NOT EXISTS rows (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      body TEXT NOT NULL,
      updated_ms INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (collection, id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS rows_by_change ON rows (collection, updated_ms);
    CREATE TABLE IF NOT EXISTS item_updates (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      item_id TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS item_updates_by_item ON item_updates (item_id, seq);
    CREATE TABLE IF NOT EXISTS item_snapshots (item_id TEXT PRIMARY KEY, snapshot TEXT);
    CREATE TABLE IF NOT EXISTS card_reviews (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL,
      rating INTEGER NOT NULL,
      reviewed_at TEXT NOT NULL,
      fsrs_before TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_ms INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL,
      body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_by_thread ON messages (thread_id, seq);
    -- Courses, lessons and what hangs off them. The SPA and the prompts count in integers here, so one table hands out one counter.
    CREATE TABLE IF NOT EXISTS records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      parent INTEGER,
      uuid TEXT UNIQUE,
      body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS records_by_parent ON records (kind, parent);
    -- Reminders (docs/product/reminders-notifications.md §11.2): one row per dedupe_key, single user.
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT,
      payload TEXT,
      dedupe_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      read_at TEXT
    );
`

// Course share links: one row per link ever made; a revoked or expired row is kept for the audit trail, and the
// partial unique index guarantees one live (unrevoked) link per course.
const SHARES_SQL = `
    CREATE TABLE IF NOT EXISTS course_shares (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      rotated_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS course_shares_by_subject ON course_shares (subject_id);
    CREATE UNIQUE INDEX IF NOT EXISTS course_shares_one_live ON course_shares (subject_id) WHERE revoked_at IS NULL;
`

// Long-running work (lesson writing, folder builds, backup/restore/delete): one row per job, so a restart can tell
// the user what was running and why it stopped. Expand-only: a new table, nothing existing is touched.
const JOBS_SQL = `
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      state TEXT NOT NULL,
      phase TEXT NOT NULL,
      progress TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      result TEXT,
      error TEXT,
      detail TEXT
    );
    CREATE INDEX IF NOT EXISTS jobs_by_started ON jobs (started_at);
    CREATE INDEX IF NOT EXISTS jobs_by_state ON jobs (state);
`

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'baseline',
    up(db) {
      db.exec(BASELINE_SQL)
    },
  },
  {
    version: 2,
    name: 'course-shares',
    up(db) {
      db.exec(SHARES_SQL)
    },
  },
  {
    version: 3,
    name: 'jobs',
    up(db) {
      db.exec(JOBS_SQL)
    },
  },
]

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version

export function userVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined
  return Number(row ? Object.values(row)[0] ?? 0 : 0)
}

/** The version recorded in a database file, or null when there is no file yet. A damaged file throws. */
export function schemaVersionOf(path: string): number | null {
  if (!existsSync(path)) return null
  const db = new DatabaseSync(path, { readOnly: true })
  try { return userVersion(db) } finally { db.close() }
}

export function migrate(db: DatabaseSync, migrations: Migration[] = MIGRATIONS): { from: number; to: number; applied: string[] } {
  const ordered = [...migrations].sort((a, b) => a.version - b.version)
  const target = ordered.at(-1)?.version ?? 0
  const from = userVersion(db)
  if (from > target) throw new SchemaTooNewError(from, target)
  let at = from
  const applied: string[] = []
  for (const step of ordered.filter((m) => m.version > from)) {
    if (step.version !== at + 1) throw new Error(`Schema migrations must be consecutive: expected version ${at + 1}, found ${step.version}.`)
    db.exec('BEGIN IMMEDIATE')
    try {
      step.up(db)
      db.exec(`PRAGMA user_version = ${step.version}`)
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* the migration failure is the error to report */ }
      throw new MigrationFailedError(step.version, step.name, from, error)
    }
    at = step.version
    applied.push(step.name)
  }
  return { from, to: at, applied }
}

export interface StoreOptions {
  /** Tests only: a different migration list, to exercise an upgrade or a failed migration. */
  migrations?: Migration[]
}

export function openStore(path: string, opts: StoreOptions = {}) {
  const migrations = opts.migrations ?? MIGRATIONS
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout = 5000;')
    const target = migrations.reduce((max, m) => Math.max(max, m.version), 0)
    const from = userVersion(db)
    if (from > target) throw new SchemaTooNewError(from, target)
    db.exec('PRAGMA journal_mode = WAL;')
    if (from < target) migrate(db, migrations)
    // Older builds stored a goal with no finish line as finish_kind 'none'; the column is nullable, so normalise them.
    db.prepare(`UPDATE rows SET body = json_set(body, '$.finish_kind', NULL), updated_ms = ? WHERE collection = 'goals' AND json_extract(body, '$.finish_kind') = 'none'`).run(Date.now())
  } catch (error) {
    try { db.close() } catch { /* already failing */ }
    throw error
  }

  const parse = (rows: unknown[]) => rows.map((r) => JSON.parse((r as { body: string }).body) as Row)
  let mutations = 0
  // Work that started under an epoch stops writing once it is stale. The epoch moves when the data is wiped
  // (delete-all-data) or this store closes (a restore swaps it out), so late work cannot write into a new world.
  let epoch = 0
  const liveRows = db.prepare('SELECT body FROM rows WHERE collection = ? AND deleted = 0')
  const oneRow = db.prepare('SELECT body FROM rows WHERE collection = ? AND id = ?')
  const changedRows = db.prepare('SELECT body FROM rows WHERE collection = ? AND updated_ms > ? ORDER BY updated_ms, id')
  const upsert = db.prepare(`
    INSERT INTO rows (collection, id, body, updated_ms, deleted) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (collection, id) DO UPDATE SET body = excluded.body, updated_ms = excluded.updated_ms, deleted = excluded.deleted
  `)

  const store = {
    db,

    /** Live rows of a collection, unordered. */
    live: (c: Collection): Row[] => parse(liveRows.all(c)),

    /** One row, tombstone or not. */
    find(c: Collection, id: string): Row | null {
      const row = oneRow.get(c, id) as { body: string } | undefined
      return row ? (JSON.parse(row.body) as Row) : null
    },

    /** One live row. */
    get(c: Collection, id: string): Row | null {
      const row = store.find(c, id)
      return row && !row.deleted_at ? row : null
    },

    /** Everything written after a moment, tombstones included. */
    changedSince: (c: Collection, ms: number): Row[] => parse(changedRows.all(c, ms)),

    put(c: Collection, row: Row): Row {
      const now = Date.now()
      const next: Row = { ...row, created_at: row.created_at ?? wireTime(now), updated_at: wireTime(now), deleted_at: row.deleted_at ?? null }
      upsert.run(c, next.id, JSON.stringify(next), now, next.deleted_at ? 1 : 0)
      mutations++
      return next
    },

    /** A tombstone instead of a delete, so `/changes` can tell the screens. */
    bury: (c: Collection, row: Row): Row => store.put(c, { ...row, deleted_at: wireTime(Date.now()) }),

    /** A new record. Its id is the database's, written back into the body so a body read alone is whole. */
    add(kind: RecordKind, parent: number | null, fields: Record<string, any>, uuid: string | null = null): Rec {
      const now = wireTime(Date.now())
      const row = { created_at: now, updated_at: now, ...fields }
      const id = Number(db.prepare('INSERT INTO records (kind, parent, uuid, body) VALUES (?, ?, ?, ?)').run(kind, parent, uuid, JSON.stringify(row)).lastInsertRowid)
      const whole = { ...row, id } as Rec
      db.prepare('UPDATE records SET body = ? WHERE id = ?').run(JSON.stringify(whole), id)
      mutations++
      return whole
    },

    rec(kind: RecordKind, id: number): Rec | null {
      const row = db.prepare('SELECT body FROM records WHERE id = ? AND kind = ?').get(id, kind) as { body: string } | undefined
      return row ? JSON.parse(row.body) as Rec : null
    },

    recByUuid(kind: RecordKind, uuid: string): Rec | null {
      const row = db.prepare('SELECT body FROM records WHERE uuid = ? AND kind = ?').get(uuid, kind) as { body: string } | undefined
      return row ? JSON.parse(row.body) as Rec : null
    },

    /** Oldest first; of one parent, or every one of the kind. */
    recs(kind: RecordKind, parent?: number): Rec[] {
      const rows = parent === undefined
        ? db.prepare('SELECT body FROM records WHERE kind = ? ORDER BY id').all(kind)
        : db.prepare('SELECT body FROM records WHERE kind = ? AND parent = ? ORDER BY id').all(kind, parent)
      return (rows as { body: string }[]).map((r) => JSON.parse(r.body) as Rec)
    },

    save(kind: RecordKind, row: Rec, touch = true): Rec {
      const next = touch ? { ...row, updated_at: wireTime(Date.now()) } : row
      db.prepare('UPDATE records SET body = ? WHERE id = ? AND kind = ?').run(JSON.stringify(next), row.id, kind)
      mutations++
      return next
    },

    drop(kind: RecordKind, id: number): void {
      db.prepare('DELETE FROM records WHERE id = ? AND kind = ?').run(id, kind)
      mutations++
    },

    getMeta<T>(key: string): T | null {
      const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
      return row ? (JSON.parse(row.value) as T) : null
    },

    setMeta(key: string, value: unknown): void {
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
    },

    /** All of it or none of it: a course and everything filed under it go together. */
    tx<T>(work: () => T): T {
      db.exec('BEGIN IMMEDIATE')
      try {
        const out = work()
        db.exec('COMMIT')
        return out
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },

    /** Bumped on every row or record write; the search index rebuilds when it moves. */
    mutations: () => mutations,

    /** The current epoch of this data. Capture it when work starts; compare it before every write that follows an await. */
    epoch: (): number => epoch,

    /** Make work that started before now stale. delete-all-data calls this once its wipe transaction has committed. */
    invalidate: (): void => { epoch += 1 },

    /** Where uploaded files live, beside the database. */
    filesDir: join(dirname(path), 'files'),

    close: () => { epoch += 1; db.close() },
  }
  return store
}
