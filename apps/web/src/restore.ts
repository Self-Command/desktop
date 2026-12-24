// Restore from a bilimind-backup/1 zip: validate and migrate everything in a staging folder first; only then
// snapshot the live data and install. Any failure before the swap leaves live data untouched; an install failure
// puts the snapshot back.
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join, resolve } from 'node:path'
import { spaceAt, StorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { MIGRATIONS, migrate, type Migration } from '../../companion/merged/shell/src/api/store.ts'
import { ArchiveError, extractZip } from './archive.ts'
import type { BackupManifest } from './backup.ts'
import { HttpError } from './errors.ts'
import { sha256File, utcStamp } from './util.ts'

export type StagePhase = 'extract' | 'validate' | 'migrate'

export interface StageProgress {
  phase: StagePhase
  percent: number
  bytes_done: number
  bytes_total: number
  files_done: number
}

export interface StagedRestore {
  workDir: string
  payloadDir: string
  manifest: BackupManifest
  sourceSchemaVersion: number
  schemaVersion: number
  migrated: boolean
  /** Number of `files/` entries restored. */
  files: number
  /** Total uncompressed bytes extracted (database, files, config, logs). */
  bytes: number
}

export interface StageOptions {
  archivePath: string
  /** When the archive lives in the backups folder, verify its .sha256 sidecar if one exists. */
  archiveId?: string
  dataDir: string
  backupsDir?: string
  migrations?: Migration[]
  maxBytes?: number
  onProgress?: (progress: StageProgress) => void
}

const TOP_LEVEL = new Set(['manifest.json', 'companion.db', 'auth.json', 'keys.json'])
const allowedRestoreEntry = (name: string): boolean =>
  TOP_LEVEL.has(name) || name.startsWith('files/') || name.startsWith('config/') || name.startsWith('logs/')

const DEFAULT_MAX_UNCOMPRESSED = 16 * 1024 * 1024 * 1024
const SPACE_MARGIN = 64 * 1024 * 1024

export async function stageRestore(opts: StageOptions): Promise<StagedRestore> {
  const dataDir = resolve(opts.dataDir)
  const backupsDir = resolve(opts.backupsDir ?? join(dataDir, 'backups'))
  const migrations = opts.migrations ?? MIGRATIONS
  const targetVersion = migrations.reduce((max, m) => Math.max(max, m.version), 0)
  const archivePath = resolve(opts.archivePath)
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  mkdirSync(backupsDir, { recursive: true, mode: 0o700 })

  const archiveBytes = statSync(archivePath).size
  if (opts.archiveId) {
    const sidecar = join(backupsDir, `${opts.archiveId}.sha256`)
    if (existsSync(sidecar)) {
      const expected = /^([0-9a-f]{64})\b/.exec(readFileSync(sidecar, 'utf8'))?.[1]
      if (!expected || expected !== sha256File(archivePath)) {
        throw new ArchiveError('The backup archive does not match its .sha256 checksum.', 'integrity_failed')
      }
    }
  }

  const space = spaceAt(dataDir)
  const hardCap = opts.maxBytes ?? DEFAULT_MAX_UNCOMPRESSED
  if (space && space.free_bytes < archiveBytes + SPACE_MARGIN) {
    throw new StorageError('storage_full', `There is not enough free space to unpack this backup (${Math.ceil(archiveBytes / 1_048_576)} MB archive, ${Math.floor(space.free_bytes / 1_048_576)} MB free). Nothing was changed.`)
  }
  const maxBytes = space ? Math.max(0, Math.min(hardCap, space.free_bytes - SPACE_MARGIN)) : hardCap

  const workDir = join(backupsDir, `.restore-${utcStamp()}-${Math.random().toString(36).slice(2, 8)}`)
  const payloadDir = join(workDir, 'payload')
  try {
    mkdirSync(payloadDir, { recursive: true, mode: 0o700 })
    const extracted = await extractZip(archivePath, payloadDir, {
      allowed: allowedRestoreEntry,
      maxBytes,
      onProgress: (done, total, bytesDone, filesDone) => {
        opts.onProgress?.({ phase: 'extract', percent: total ? Math.min(70, Math.floor((done / total) * 70)) : 0, bytes_done: done, bytes_total: total, files_done: filesDone })
      },
    })
    opts.onProgress?.({ phase: 'validate', percent: 75, bytes_done: archiveBytes, bytes_total: archiveBytes, files_done: extracted.files.length })

    const manifestPath = join(payloadDir, 'manifest.json')
    if (!existsSync(manifestPath) || statSync(manifestPath).size > 1024 * 1024) throw new ArchiveError('The backup has no manifest.json.')
    let manifest: BackupManifest
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as BackupManifest
    } catch {
      throw new ArchiveError('The backup manifest.json is not readable JSON.')
    }
    if (!manifest || manifest.format !== 'bilimind-backup/1'
      || typeof manifest.companion_db_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(manifest.companion_db_sha256)
      || typeof manifest.companion_db_bytes !== 'number') {
      throw new ArchiveError('The backup manifest is incomplete or from another format.')
    }

    const dbPath = join(payloadDir, 'companion.db')
    if (!existsSync(dbPath) || !statSync(dbPath).isFile()) throw new ArchiveError('The backup has no companion.db.')
    if (statSync(dbPath).size !== manifest.companion_db_bytes) throw new ArchiveError('The backup database does not match the size in its manifest.', 'integrity_failed')
    if (sha256File(dbPath) !== manifest.companion_db_sha256) throw new ArchiveError('The backup database does not match the checksum in its manifest.', 'integrity_failed')

    let sourceSchemaVersion: number
    try {
      const db = new DatabaseSync(dbPath, { readOnly: true })
      try {
        const integrity = (db.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[])
          .map((row) => String(Object.values(row)[0] ?? '')).join('; ')
        if (integrity !== 'ok') throw new ArchiveError(`The backup database failed its integrity check: ${integrity.slice(0, 200)}`, 'integrity_failed')
        const version = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined
        sourceSchemaVersion = Number(version ? Object.values(version)[0] ?? 0 : 0)
      } finally {
        db.close()
      }
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new ArchiveError('The backup database is not a readable SQLite file.', 'integrity_failed')
    }
    if (sourceSchemaVersion > targetVersion) {
      throw new HttpError(422, 'schema_newer', `This backup uses schema version ${sourceSchemaVersion}, but this build supports up to ${targetVersion}. Update the server first, or use a backup made with this version.`)
    }

    let schemaVersion = sourceSchemaVersion
    if (sourceSchemaVersion < targetVersion) {
      opts.onProgress?.({ phase: 'migrate', percent: 85, bytes_done: archiveBytes, bytes_total: archiveBytes, files_done: extracted.files.length })
      const db = new DatabaseSync(dbPath)
      try { migrate(db, migrations); schemaVersion = targetVersion } finally { db.close() }
      const check = new DatabaseSync(dbPath, { readOnly: true })
      try {
        const integrity = (check.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[])
          .map((row) => String(Object.values(row)[0] ?? '')).join('; ')
        if (integrity !== 'ok') throw new ArchiveError('The migrated backup database failed its integrity check.', 'integrity_failed')
      } finally {
        check.close()
      }
      for (const side of ['companion.db-wal', 'companion.db-shm']) rmSync(join(payloadDir, side), { force: true })
    }

    return {
      workDir,
      payloadDir,
      manifest,
      sourceSchemaVersion,
      schemaVersion,
      migrated: sourceSchemaVersion < targetVersion,
      files: extracted.files.filter((name) => name.startsWith('files/')).length,
      bytes: extracted.bytes,
    }
  } catch (error) {
    try { rmSync(workDir, { recursive: true, force: true }) } catch { /* best effort */ }
    throw error
  }
}

export interface CurrentSnapshot {
  name: string
  dir: string
  configInData: boolean
  movedDb: boolean
  movedFiles: boolean
  movedConfig: boolean
  movedSecrets: string[]
  liveLog: boolean
}

function movePath(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
  try {
    renameSync(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    cpSync(from, to, { recursive: true })
    rmSync(from, { recursive: true, force: true })
  }
}

/** Copy a secret back into the data root while keeping the snapshot's copy, so a rollback can still restore it. */
function restoreSecretCopy(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
  copyFileSync(from, to)
  try { chmodSync(to, 0o600) } catch { /* Windows */ }
}

function snapshotConfigDir(dataDir: string, configDir: string): 'in-data' | 'is-data' | 'outside' {
  if (configDir === join(dataDir, 'config')) return 'in-data'
  if (configDir === dataDir) return 'is-data'
  return 'outside'
}

/** Move the live business data aside so a restore can be undone. Call only while no connection holds the database. */
export function snapshotCurrentData(opts: { dataDir: string; configDir: string; backupsDir?: string }): CurrentSnapshot {
  const dataDir = resolve(opts.dataDir)
  const configDir = resolve(opts.configDir)
  const backupsDir = resolve(opts.backupsDir ?? join(dataDir, 'backups'))
  mkdirSync(backupsDir, { recursive: true, mode: 0o700 })
  const stamp = utcStamp()
  let name = `pre-restore-${stamp}`
  for (let n = 2; existsSync(join(backupsDir, name)); n += 1) name = `pre-restore-${stamp}-${n}`
  const dir = join(backupsDir, name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const snapshot: CurrentSnapshot = { name, dir, configInData: snapshotConfigDir(dataDir, configDir) !== 'outside', movedDb: false, movedFiles: false, movedConfig: false, movedSecrets: [], liveLog: existsSync(join(dataDir, 'logs', 'acceptance.jsonl')) }
  try {
    if (existsSync(join(dataDir, 'companion.db'))) {
      movePath(join(dataDir, 'companion.db'), join(dir, 'companion.db'))
      snapshot.movedDb = true
    }
    for (const side of ['companion.db-wal', 'companion.db-shm']) {
      if (existsSync(join(dataDir, side))) movePath(join(dataDir, side), join(dir, side))
    }
    if (existsSync(join(dataDir, 'files'))) {
      movePath(join(dataDir, 'files'), join(dir, 'files'))
      snapshot.movedFiles = true
    }
    const mode = snapshotConfigDir(dataDir, configDir)
    if (mode === 'in-data') {
      if (existsSync(configDir)) { movePath(configDir, join(dir, 'config')); snapshot.movedConfig = true }
    } else if (mode === 'is-data') {
      mkdirSync(join(dir, 'config'), { recursive: true, mode: 0o700 })
      for (const file of ['config.json', 'ledger.jsonl']) {
        if (existsSync(join(dataDir, file))) { movePath(join(dataDir, file), join(dir, 'config', file)); snapshot.movedConfig = true }
      }
    } else if (existsSync(configDir)) {
      mkdirSync(join(dir, 'config'), { recursive: true, mode: 0o700 })
      for (const entry of readdirSync(configDir)) {
        movePath(join(configDir, entry), join(dir, 'config', entry))
        snapshot.movedConfig = true
      }
    }
    for (const secret of ['auth.json', 'keys.json']) {
      if (existsSync(join(dataDir, secret))) { movePath(join(dataDir, secret), join(dir, secret)); snapshot.movedSecrets.push(secret) }
    }
    if (existsSync(join(dataDir, 'logs'))) cpSync(join(dataDir, 'logs'), join(dir, 'logs'), { recursive: true })
    return snapshot
  } catch (error) {
    rollbackSnapshot(snapshot, { dataDir, configDir, installed: false })
    throw error
  }
}

function configTargets(dataDir: string, configDir: string): { mode: 'in-data' | 'is-data' | 'outside'; target: string } {
  return { mode: snapshotConfigDir(dataDir, configDir), target: configDir }
}

function clearDir(dir: string): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir)) rmSync(join(dir, entry), { recursive: true, force: true })
}

/**
 * Put the staged payload into the data root. On any failure the snapshot is rolled back and a `restore_failed`
 * error is thrown. The staging folder is removed either way.
 */
export function installStaged(
  staged: StagedRestore,
  snapshot: CurrentSnapshot,
  opts: { dataDir: string; configDir: string },
): { pre_restore_snapshot: string } {
  const dataDir = resolve(opts.dataDir)
  const configDir = resolve(opts.configDir)
  const payload = staged.payloadDir
  try {
    for (const side of ['companion.db-wal', 'companion.db-shm']) rmSync(join(dataDir, side), { force: true })
    movePath(join(payload, 'companion.db'), join(dataDir, 'companion.db'))

    const payloadFiles = join(payload, 'files')
    if (existsSync(payloadFiles)) movePath(payloadFiles, join(dataDir, 'files'))
    else mkdirSync(join(dataDir, 'files'), { recursive: true, mode: 0o700 })

    const { mode } = configTargets(dataDir, configDir)
    const payloadConfig = join(payload, 'config')
    if (mode === 'in-data') {
      if (existsSync(payloadConfig)) movePath(payloadConfig, configDir)
      else mkdirSync(configDir, { recursive: true, mode: 0o700 })
    } else if (mode === 'is-data') {
      if (existsSync(payloadConfig)) {
        for (const entry of readdirSync(payloadConfig)) movePath(join(payloadConfig, entry), join(dataDir, entry))
      }
    } else {
      mkdirSync(configDir, { recursive: true, mode: 0o700 })
      clearDir(configDir)
      if (existsSync(payloadConfig)) {
        for (const entry of readdirSync(payloadConfig)) movePath(join(payloadConfig, entry), join(configDir, entry))
      }
    }

    if (!snapshot.liveLog && existsSync(join(payload, 'logs', 'acceptance.jsonl'))) {
      mkdirSync(join(dataDir, 'logs'), { recursive: true, mode: 0o700 })
      movePath(join(payload, 'logs', 'acceptance.jsonl'), join(dataDir, 'logs', 'acceptance.jsonl'))
    }

    for (const secret of ['auth.json', 'keys.json']) {
      const fromArchive = join(payload, secret)
      const saved = join(snapshot.dir, secret)
      if (existsSync(fromArchive)) movePath(fromArchive, join(dataDir, secret))
      // The archive keeps the snapshot's copy of an original secret (not move it): if the install or reopen
      // fails, rollback must be able to put that exact file back instead of leaving the data root without it.
      else if (existsSync(saved)) restoreSecretCopy(saved, join(dataDir, secret))
    }
    return { pre_restore_snapshot: snapshot.name }
  } catch (error) {
    const rollback = rollbackSnapshot(snapshot, { dataDir, configDir, installed: true })
    const detail = error instanceof Error ? error.message : String(error)
    const note = rollback.ok ? `The previous data was put back from backups/${snapshot.name}.` : `Rollback was incomplete (${rollback.problems.join('; ')}); the previous data is in backups/${snapshot.name}.`
    throw new HttpError(500, 'restore_failed', `Installing the backup failed: ${detail}. ${note}`, { hint: 'Check disk space and the data folder permissions, then try again.', retryable: true })
  } finally {
    try { rmSync(staged.workDir, { recursive: true, force: true }) } catch { /* best effort */ }
  }
}

/** Undo a snapshot: remove what the restore installed and move the saved originals back. */
export function rollbackSnapshot(snapshot: CurrentSnapshot, opts: { dataDir: string; configDir: string; installed: boolean }): { ok: boolean; problems: string[] } {
  const dataDir = resolve(opts.dataDir)
  const configDir = resolve(opts.configDir)
  const problems: string[] = []
  const attempt = (label: string, step: () => void) => {
    try { step() } catch (error) { problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`) }
  }

  attempt('database', () => {
    if (!snapshot.movedDb && !opts.installed) return
    for (const file of ['companion.db', 'companion.db-wal', 'companion.db-shm']) rmSync(join(dataDir, file), { force: true })
    if (existsSync(join(snapshot.dir, 'companion.db'))) movePath(join(snapshot.dir, 'companion.db'), join(dataDir, 'companion.db'))
    for (const side of ['companion.db-wal', 'companion.db-shm']) {
      if (existsSync(join(snapshot.dir, side))) movePath(join(snapshot.dir, side), join(dataDir, side))
    }
  })

  attempt('files', () => {
    if (!snapshot.movedFiles && !opts.installed) return
    rmSync(join(dataDir, 'files'), { recursive: true, force: true })
    if (existsSync(join(snapshot.dir, 'files'))) movePath(join(snapshot.dir, 'files'), join(dataDir, 'files'))
  })

  attempt('config', () => {
    if (!snapshot.movedConfig && !opts.installed) return
    const { mode } = configTargets(dataDir, configDir)
    const saved = join(snapshot.dir, 'config')
    if (mode === 'in-data') {
      rmSync(configDir, { recursive: true, force: true })
      if (existsSync(saved)) movePath(saved, configDir)
    } else if (mode === 'is-data') {
      for (const file of ['config.json', 'ledger.jsonl']) rmSync(join(dataDir, file), { force: true })
      if (existsSync(saved)) for (const entry of readdirSync(saved)) movePath(join(saved, entry), join(dataDir, entry))
    } else {
      mkdirSync(configDir, { recursive: true, mode: 0o700 })
      clearDir(configDir)
      if (existsSync(saved)) for (const entry of readdirSync(saved)) movePath(join(saved, entry), join(configDir, entry))
    }
  })

  attempt('logs', () => {
    if (!snapshot.liveLog && opts.installed) rmSync(join(dataDir, 'logs', 'acceptance.jsonl'), { force: true })
  })

  attempt('secrets', () => {
    for (const secret of ['auth.json', 'keys.json']) {
      const saved = join(snapshot.dir, secret)
      const current = join(dataDir, secret)
      if (existsSync(saved)) {
        rmSync(current, { force: true })
        movePath(saved, current)
      } else if (opts.installed && !snapshot.movedSecrets.includes(secret)) {
        // Only a secret that did not exist before the restore (fresh environment) and came from the archive is removed.
        rmSync(current, { force: true })
      }
    }
  })

  return { ok: problems.length === 0, problems }
}

/** Best-effort: keep the session that asked for the restore valid in the restored database. */
export function preserveSession(db: DatabaseSync, session: { tokenHash: string; expiresAt: string }): void {
  try {
    db.prepare('INSERT OR IGNORE INTO sessions (token_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, NULL)').run(session.tokenHash, new Date().toISOString(), session.expiresAt)
  } catch { /* the operator can sign in again; never fail a restore for this */ }
}
