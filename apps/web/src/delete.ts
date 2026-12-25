// Delete all of the operator's data: every business table, uploads, settings, AI keys, drafts, server-side
// backups and the local log. Sign-in (auth.json) and the vault key (master.key) stay so the instance keeps working;
// the delete job then records its own one event in a fresh log.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { classifyStorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { HttpError } from './errors.ts'

export interface DeleteResult {
  deleted_at: string
  deleted: { files: number; bytes: number; backups: number }
  kept: string[]
  irreversible: true
}

export interface PreservedSession {
  tokenHash: string
  expiresAt: string
}

function measure(dir: string): { files: number; bytes: number } {
  if (!existsSync(dir)) return { files: 0, bytes: 0 }
  let files = 0
  let bytes = 0
  const visit = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) { visit(path); continue }
      if (!entry.isFile()) continue
      files += 1
      bytes += statSync(path).size
    }
  }
  visit(dir)
  return { files, bytes }
}

function clearConfig(configDir: string, dataDir: string): void {
  if (configDir === dataDir) {
    for (const file of ['config.json', 'ledger.jsonl']) rmSync(join(dataDir, file), { force: true })
    return
  }
  if (existsSync(configDir)) {
    for (const entry of readdirSync(configDir)) rmSync(join(configDir, entry), { recursive: true, force: true })
  }
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
}

export function deleteAllData(opts: {
  db: DatabaseSync
  dataDir: string
  configDir: string
  backupsDir?: string
  keepSession?: PreservedSession | null
  now?: Date
  /** Called once the transaction that clears every table has committed, before any later step can fail. */
  onWiped?: () => void
}): DeleteResult {
  const dataDir = resolve(opts.dataDir)
  const configDir = resolve(opts.configDir)
  const backupsDir = resolve(opts.backupsDir ?? join(dataDir, 'backups'))
  const deletedAt = (opts.now ?? new Date()).toISOString()
  const counts = { files: 0, bytes: 0, backups: 0 }

  try {
    const filesDir = join(dataDir, 'files')
    const measured = measure(filesDir)
    counts.files = measured.files
    counts.bytes = measured.bytes
    rmSync(filesDir, { recursive: true, force: true })
    mkdirSync(filesDir, { recursive: true, mode: 0o700 })

    clearConfig(configDir, dataDir)
    rmSync(join(dataDir, 'drafts'), { recursive: true, force: true })
    rmSync(join(dataDir, 'keys.json'), { force: true })

    if (existsSync(backupsDir)) {
      for (const entry of readdirSync(backupsDir)) {
        if (entry.endsWith('.zip')) counts.backups += 1
        rmSync(join(backupsDir, entry), { recursive: true, force: true })
      }
      mkdirSync(backupsDir, { recursive: true, mode: 0o700 })
    }

    const db = opts.db
    db.exec('PRAGMA secure_delete = ON;')
    let hadSessions = false
    db.exec('BEGIN IMMEDIATE')
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[])
        .map((row) => row.name)
      hadSessions = tables.includes('sessions')
      for (const table of tables) db.exec(`DELETE FROM "${table.replace(/"/g, '""')}"`)
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'").get()) db.exec('DELETE FROM sqlite_sequence')
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* the failure is the error to report */ }
      throw error
    }
    // The tables are gone from here on: work started earlier must stop writing now, even if a later step fails and
    // this delete reports failure. A transaction that rolls back never reaches this line.
    opts.onWiped?.()

    // Empty-state markers, and the session that asked for the delete so the operator is not signed out by it.
    const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    setMeta.run('starter_seeded', JSON.stringify(true))
    setMeta.run('data_deleted_at', JSON.stringify(deletedAt))
    if (hadSessions && opts.keepSession && !db.prepare('SELECT 1 FROM sessions WHERE token_hash = ?').get(opts.keepSession.tokenHash)) {
      db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, NULL)').run(opts.keepSession.tokenHash, deletedAt, opts.keepSession.expiresAt)
    }

    // Rewrite the file so deleted pages do not survive, then fold the write-ahead log back in.
    db.exec('VACUUM')
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') } catch { /* next checkpoint folds it */ }

    // The local log is data too: reset it; the delete job appends its own event to a fresh file.
    const logFile = join(dataDir, 'logs', 'acceptance.jsonl')
    if (existsSync(logFile)) writeFileSync(logFile, '', { encoding: 'utf8', mode: 0o600 })

    return { deleted_at: deletedAt, deleted: counts, kept: ['auth.json', 'master.key'], irreversible: true }
  } catch (error) {
    const storage = classifyStorageError(error)
    const detail = error instanceof Error ? error.message : String(error)
    throw new HttpError(500, 'delete_failed', `Deleting all data did not finish: ${detail}`, {
      hint: storage?.hint ?? 'Run the delete again; it is safe to repeat and removes whatever is left.',
      retryable: true,
    })
  }
}
