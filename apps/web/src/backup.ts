// Full backup: one zip with a consistent SQLite snapshot, uploads, settings and the acceptance log. The archive
// goes to a .partial file first and is renamed only when complete, so a failed run never leaves something that
// looks like a backup.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join, resolve } from 'node:path'
import { requireSpace, StorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { isAlreadyCompressed, ZipWriter } from './archive.ts'
import { HttpError } from './errors.ts'
import { backupOrderOf, isBackupId, sha256File, tick, utcStamp } from './util.ts'

export const BACKUP_FORMAT = 'bilimind-backup/1'
export const DEFAULT_KEEP = 7

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  created_at: string
  app_version: string
  sqlite_user_version: number
  companion_db_sha256: string
  companion_db_bytes: number
  stats: { rows: number; records: number; sessions: number; files: number; files_bytes: number; config_files: number; logs: number }
  secrets_included: boolean
  contents: string[]
}

export type BackupPhase = 'snapshot' | 'files' | 'config' | 'logs' | 'archive' | 'finalize'

export interface BackupProgress {
  phase: BackupPhase
  percent: number
  bytes_done: number
  bytes_total: number
  files_done: number
  files_total: number
}

export interface BackupResult {
  path: string
  backup_id: string
  filename: string
  size_bytes: number
  sha256: string
  created_at: string
  manifest: BackupManifest
}

export interface BackupOptions {
  dataDir: string
  configDir: string
  backupsDir?: string
  version: string
  includeSecrets?: boolean
  keep?: number
  /** Write the archive here instead of the backups folder (CLI --out). */
  outFile?: string
  onProgress?: (progress: BackupProgress) => void
}

export interface BackupEntry {
  backup_id: string
  filename: string
  size_bytes: number
  created_at: string
  sha256: string | null
}

interface FoundFile {
  rel: string
  source: string
  size: number
  mtime: Date
}

function walk(root: string): FoundFile[] {
  const out: FoundFile[] = []
  if (!existsSync(root)) return out
  const visit = (dir: string, prefix: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      const source = join(dir, entry.name)
      if (entry.isDirectory()) { visit(source, rel); continue }
      if (!entry.isFile()) continue // symlinks and devices are not data files
      const info = statSync(source)
      out.push({ rel, source, size: info.size, mtime: info.mtime })
    }
  }
  visit(root, '')
  return out
}

function configFiles(dataDir: string, configDir: string): FoundFile[] {
  if (configDir === dataDir) {
    // A custom setup that points the config folder at the data root: only the settings files belong to this slice.
    return ['config.json', 'ledger.jsonl'].flatMap((name) => {
      const source = join(dataDir, name)
      if (!existsSync(source)) return []
      const info = statSync(source)
      return info.isFile() ? [{ rel: name, source, size: info.size, mtime: info.mtime }] : []
    })
  }
  return walk(configDir)
}

/** One consistent snapshot of the database, safe while the server is running (WAL). */
export function snapshotDatabase(dbPath: string, dest: string): void {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout = 5000;')
    db.prepare('VACUUM INTO ?').run(dest)
  } catch (error) {
    try { unlinkSync(dest) } catch { /* nothing written */ }
    throw error
  } finally {
    db.close()
  }
}

function inspectDatabase(path: string): { userVersion: number; rows: number; records: number; sessions: number } {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const integrity = (db.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[])
      .map((row) => String(Object.values(row)[0] ?? '')).join('; ')
    if (integrity !== 'ok') throw new StorageError('storage_corrupt', `The database snapshot failed its integrity check: ${integrity.slice(0, 200)}`)
    const count = (table: string): number => {
      try { return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n) } catch { return 0 }
    }
    const version = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined
    return { userVersion: Number(version ? Object.values(version)[0] ?? 0 : 0), rows: count('rows'), records: count('records'), sessions: count('sessions') }
  } finally {
    db.close()
  }
}

export function listBackups(backupsDir: string): BackupEntry[] {
  if (!existsSync(backupsDir)) return []
  const rows: { entry: BackupEntry; at: number; seq: number }[] = []
  for (const filename of readdirSync(backupsDir).filter(isBackupId)) {
    let info: ReturnType<typeof statSync>
    try { info = statSync(join(backupsDir, filename)) } catch { continue }
    if (!info.isFile()) continue
    let sha256: string | null = null
    const sidecar = join(backupsDir, `${filename}.sha256`)
    if (existsSync(sidecar)) {
      try { sha256 = /^([0-9a-f]{64})\b/.exec(readFileSync(sidecar, 'utf8'))?.[1] ?? null } catch { sha256 = null }
    }
    const order = backupOrderOf(filename)
    rows.push({
      entry: { backup_id: filename, filename, size_bytes: info.size, created_at: (order ? new Date(order.at) : info.mtime).toISOString(), sha256 },
      at: order?.at ?? info.mtimeMs,
      seq: order?.seq ?? 0,
    })
  }
  // Newest first, including several backups in the same UTC second: -10 is newer than -2, and both are newer than the unsuffixed name.
  return rows.sort((a, b) => b.at - a.at || b.seq - a.seq).map((row) => row.entry)
}

function pruneBackups(backupsDir: string, keep: number): void {
  if (!Number.isFinite(keep) || keep < 1) return
  for (const old of listBackups(backupsDir).slice(keep)) {
    try { unlinkSync(join(backupsDir, old.filename)) } catch { /* next run retries */ }
    try { unlinkSync(join(backupsDir, `${old.filename}.sha256`)) } catch { /* next run retries */ }
  }
}

export async function createBackup(opts: BackupOptions): Promise<BackupResult> {
  const dataDir = resolve(opts.dataDir)
  const configDir = resolve(opts.configDir)
  const backupsDir = resolve(opts.backupsDir ?? join(dataDir, 'backups'))
  const dbPath = join(dataDir, 'companion.db')
  if (!existsSync(dbPath)) throw new HttpError(422, 'invalid_request', 'There is no database in the data folder yet. Start the instance once before backing up.')
  mkdirSync(backupsDir, { recursive: true, mode: 0o700 })

  const createdAt = new Date()
  const stamp = utcStamp(createdAt)
  let filename = `bilimind-backup-${stamp}.zip`
  const outFile = opts.outFile ? resolve(opts.outFile) : null
  if (!outFile) {
    for (let n = 2; existsSync(join(backupsDir, filename)); n += 1) filename = `bilimind-backup-${stamp}-${n}.zip`
  }
  const targetPath = outFile ?? join(backupsDir, filename)
  const partialPath = `${targetPath}.partial`
  const workDir = join(backupsDir, `.work-${stamp}-${Math.random().toString(36).slice(2, 8)}`)

  let writer: ZipWriter | null = null
  let bytesTotal = 0
  let bytesDone = 0
  let filesDone = 0

  try {
    mkdirSync(workDir, { recursive: true, mode: 0o700 })
    mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 })

    const emit = (phase: BackupPhase, filesTotal: number): void => {
      opts.onProgress?.({
        phase,
        percent: bytesTotal > 0 ? Math.min(99, Math.floor((bytesDone / bytesTotal) * 100)) : 0,
        bytes_done: bytesDone,
        bytes_total: bytesTotal,
        files_done: filesDone,
        files_total: filesTotal,
      })
    }

    emit('snapshot', 0)
    const snapshotPath = join(workDir, 'companion.db')
    snapshotDatabase(dbPath, snapshotPath)
    // The backup's own job row is in the snapshot because it is running now. Leave it out: a backup restored later
    // must not report the backup that produced it as interrupted by a restart.
    const snapshotDb = new DatabaseSync(snapshotPath)
    try {
      snapshotDb.prepare("DELETE FROM jobs WHERE kind = 'backup' AND state = 'running'").run()
    } catch {
      /* a database from before the jobs table has nothing to remove */
    } finally {
      snapshotDb.close()
    }
    const info = inspectDatabase(snapshotPath)
    const dbBytes = statSync(snapshotPath).size
    const dbSha = sha256File(snapshotPath)

    const uploadFiles = walk(join(dataDir, 'files'))
    const settings = configFiles(dataDir, configDir)
    const logPath = join(dataDir, 'logs', 'acceptance.jsonl')
    const hasLog = existsSync(logPath) && statSync(logPath).isFile()
    const secretFiles: FoundFile[] = opts.includeSecrets
      ? ['auth.json', 'keys.json'].flatMap((name) => {
        const source = join(dataDir, name)
        if (!existsSync(source)) return []
        const stat = statSync(source)
        return stat.isFile() ? [{ rel: name, source, size: stat.size, mtime: stat.mtime }] : []
      })
      : []

    const entries: { name: string; source: string; size: number; mtime: Date; compress: boolean; phase: BackupPhase }[] = [
      ...uploadFiles.map((file) => ({ name: `files/${file.rel}`, source: file.source, size: file.size, mtime: file.mtime, compress: !isAlreadyCompressed(file.rel), phase: 'files' as const })),
      ...settings.map((file) => ({ name: `config/${file.rel}`, source: file.source, size: file.size, mtime: file.mtime, compress: !isAlreadyCompressed(file.rel), phase: 'config' as const })),
      ...(hasLog ? [{ name: 'logs/acceptance.jsonl', source: logPath, size: statSync(logPath).size, mtime: statSync(logPath).mtime, compress: true, phase: 'logs' as const }] : []),
      ...secretFiles.map((file) => ({ name: file.rel, source: file.source, size: file.size, mtime: file.mtime, compress: true, phase: 'archive' as const })),
    ]

    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      created_at: createdAt.toISOString(),
      app_version: opts.version,
      sqlite_user_version: info.userVersion,
      companion_db_sha256: dbSha,
      companion_db_bytes: dbBytes,
      stats: {
        rows: info.rows,
        records: info.records,
        sessions: info.sessions,
        files: uploadFiles.length,
        files_bytes: uploadFiles.reduce((n, file) => n + file.size, 0),
        config_files: settings.length,
        logs: hasLog ? 1 : 0,
      },
      secrets_included: secretFiles.length > 0,
      contents: [
        'manifest.json',
        'companion.db',
        ...(uploadFiles.length ? ['files/'] : []),
        ...(settings.length ? ['config/'] : []),
        ...(hasLog ? ['logs/'] : []),
        ...secretFiles.map((file) => file.rel),
      ],
    }
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
    const manifestBytes = Buffer.byteLength(manifestText, 'utf8')
    const entriesBytes = entries.reduce((n, entry) => n + entry.size, 0)
    bytesTotal = dbBytes + entriesBytes + manifestBytes

    // Catch a full disk before writing gigabytes; a real ENOSPC mid-write is still classified and cleaned up below.
    requireSpace(dataDir, dbBytes + Math.min(entriesBytes, 512 * 1024 * 1024) + manifestBytes, 32 * 1024 * 1024)
    emit('snapshot', entries.length)
    await tick()

    writer = new ZipWriter(partialPath)
    await writer.addFile({ name: 'companion.db', source: snapshotPath, size: dbBytes, mtime: createdAt, compress: true }, async (bytes) => {
      bytesDone += bytes
      emit('snapshot', entries.length)
    })

    const filesTotal = entries.length
    let phase: BackupPhase | null = null
    for (const entry of entries) {
      if (entry.phase !== phase) { phase = entry.phase; emit(phase, filesTotal) }
      await writer.addFile({ name: entry.name, source: entry.source, size: entry.size, mtime: entry.mtime, compress: entry.compress }, async (bytes) => {
        bytesDone += bytes
        emit(entry.phase, filesTotal)
      })
      filesDone += 1
      emit(entry.phase, filesTotal)
    }
    emit('archive', filesTotal)
    writer.addBuffer('manifest.json', Buffer.from(manifestText, 'utf8'), createdAt)
    bytesDone += manifestBytes
    emit('finalize', filesTotal)
    writer.finish()
    writer = null

    const sha256 = sha256File(partialPath)
    const sizeBytes = statSync(partialPath).size
    renameSync(partialPath, targetPath)
    if (!outFile) {
      writeFileSync(`${targetPath}.sha256`, `${sha256}  ${filename}\n`, { encoding: 'utf8', mode: 0o600 })
      pruneBackups(backupsDir, opts.keep ?? envKeep())
    }
    return { path: targetPath, backup_id: filename, filename, size_bytes: sizeBytes, sha256, created_at: manifest.created_at, manifest }
  } catch (error) {
    try { writer?.abort() } catch { /* already failing */ }
    try { unlinkSync(partialPath) } catch { /* nothing written */ }
    throw error
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }) } catch { /* best effort */ }
  }
}

export function envKeep(): number {
  const raw = Number(process.env.BILIMIND_BACKUP_KEEP)
  return Number.isInteger(raw) && raw >= 1 ? raw : DEFAULT_KEEP
}

export function envRestoreMaxBytes(): number {
  const raw = Number(process.env.BILIMIND_RESTORE_MAX_BYTES)
  return Number.isInteger(raw) && raw >= 1 ? raw : 2 * 1024 * 1024 * 1024
}
