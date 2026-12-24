// Operational commands that do not start the HTTP listener: the local acceptance log, session revocation, and the
// offline backup / restore paths in the runbook. They print JSON on stdout (or stderr on failure) and return an exit code.
import { existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createBackup } from './backup.ts'
import { errorBodyOf, HttpError, type ErrorBody } from './errors.ts'
import { hostRunning } from './lock.ts'
import { createAcceptanceLog, type AcceptanceLog } from './log.ts'
import { installStaged, snapshotCurrentData, stageRestore, type StagedRestore } from './restore.ts'
import { VERSION } from './version.ts'

export interface CliIo {
  out: (line: string) => void
  err: (line: string) => void
}

export const consoleIo: CliIo = { out: (line) => console.log(line), err: (line) => console.error(line) }

const TOKEN = /^[a-z][a-z0-9_.-]{0,40}$/i
const OUTCOMES = new Set(['ok', 'error', 'blocked'])

export function dataDirOf(env: NodeJS.ProcessEnv): string {
  return resolve(env.BILIMIND_DATA_DIR?.trim() || './data')
}

function argValue(argv: string[], flag: string): string | undefined {
  const at = argv.indexOf(flag)
  if (at < 0) return undefined
  const value = argv[at + 1]
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`)
  return value
}

function dirFromArgs(argv: string[], env: NodeJS.ProcessEnv): string {
  return resolve(argValue(argv, '--data-dir') ?? env.BILIMIND_DATA_DIR?.trim() ?? './data')
}

function failureBody(error: unknown): ErrorBody {
  const body = errorBodyOf(error)
  if (body.code === 'internal' && error instanceof Error) return { ...body, message: error.message }
  return body
}

export function logEventCommand(argv: string[], env: NodeJS.ProcessEnv, io: CliIo = consoleIo): number {
  const [kind, action, outcome, ...rest] = argv.slice(1)
  const message = rest.join(' ').trim().slice(0, 500)
  if (!kind || !action || !outcome || !TOKEN.test(kind) || !TOKEN.test(action) || !OUTCOMES.has(outcome)) {
    io.err('usage: main.cjs --log-event <kind> <action> <ok|error|blocked> [message]')
    return 2
  }
  const file = join(dataDirOf(env), 'logs', 'acceptance.jsonl')
  const event = createAcceptanceLog(file).record({ kind, action, outcome, ...(message ? { message } : {}) })
  io.out(JSON.stringify({ ok: true, file, event }))
  return 0
}

export function revokeSessionsCommand(argv: string[], env: NodeJS.ProcessEnv, io: CliIo = consoleIo): number {
  let dir: string
  try { dir = dirFromArgs(argv, env) } catch { dir = dataDirOf(env) }
  const file = join(dir, 'companion.db')
  if (!existsSync(file)) {
    io.out(JSON.stringify({ ok: true, revoked: 0, message: 'No database yet; nothing to revoke.' }))
    return 0
  }
  const db = new DatabaseSync(file)
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()
    if (!table) {
      io.out(JSON.stringify({ ok: true, revoked: 0, message: 'No sessions table yet; nothing to revoke.' }))
      return 0
    }
    const result = db.prepare('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL').run(new Date().toISOString())
    io.out(JSON.stringify({ ok: true, revoked: Number(result.changes) }))
    return 0
  } finally {
    db.close()
  }
}

export async function backupCommand(argv: string[], env: NodeJS.ProcessEnv, io: CliIo = consoleIo): Promise<number> {
  let logDir = dataDirOf(env)
  let log: AcceptanceLog | null = null
  try {
    const dataDir = dirFromArgs(argv, env)
    logDir = dataDir
    log = createAcceptanceLog(join(dataDir, 'logs', 'acceptance.jsonl'))
    const out = argValue(argv, '--out')
    const includeSecrets = argv.includes('--include-secrets')
    const result = await createBackup({
      dataDir,
      configDir: join(dataDir, 'config'),
      version: VERSION,
      includeSecrets,
      ...(out ? { outFile: resolve(out) } : {}),
    })
    log.record({ kind: 'backup', action: 'full', outcome: 'ok', backup_id: result.backup_id, filename: result.filename, bytes: result.size_bytes, files: result.manifest.stats.files, secrets_included: result.manifest.secrets_included })
    io.out(JSON.stringify({ ok: true, ...result }))
    return 0
  } catch (error) {
    const body = failureBody(error)
    try { (log ?? createAcceptanceLog(join(logDir, 'logs', 'acceptance.jsonl'))).record({ kind: 'backup', action: 'full', outcome: 'error', message: body.message, code: body.code }) } catch { /* best effort */ }
    io.err(JSON.stringify({ ok: false, error: body }))
    return 1
  }
}

export async function restoreCommand(argv: string[], env: NodeJS.ProcessEnv, io: CliIo = consoleIo): Promise<number> {
  let logDir = dataDirOf(env)
  let log: AcceptanceLog | null = null
  let staged: StagedRestore | null = null
  try {
    const archive = argValue(argv, '--restore')
    if (!archive) throw new HttpError(422, 'invalid_request', 'usage: main.cjs --restore <archive.zip> [--data-dir DIR]')
    const dataDir = dirFromArgs(argv, env)
    logDir = dataDir
    log = createAcceptanceLog(join(dataDir, 'logs', 'acceptance.jsonl'))
    const configDir = join(dataDir, 'config')
    const backupsDir = join(dataDir, 'backups')
    const running = hostRunning(dataDir)
    if (running !== null) {
      throw new HttpError(409, 'db_in_use', `The BiliMind server (pid ${running}) is running on ${dataDir}. Stop it before restoring from the command line, or restore from Settings while it runs.`, { retryable: true })
    }
    staged = await stageRestore({ archivePath: resolve(archive), dataDir, backupsDir })
    const summary = { files: staged.files, bytes: staged.bytes, schemaVersion: staged.schemaVersion, migrated: staged.migrated, sourceSchemaVersion: staged.sourceSchemaVersion }
    const snapshot = snapshotCurrentData({ dataDir, configDir, backupsDir })
    installStaged(staged, snapshot, { dataDir, configDir })
    staged = null
    const result = {
      source: 'cli',
      backup_id: null,
      restored_at: new Date().toISOString(),
      files_restored: summary.files,
      bytes_restored: summary.bytes,
      schema_version: summary.schemaVersion,
      migrated_from: summary.migrated ? summary.sourceSchemaVersion : null,
      pre_restore_snapshot: snapshot.name,
    }
    log.record({ kind: 'restore', action: 'full', outcome: 'ok', source: 'cli', files: summary.files, bytes: summary.bytes })
    io.out(JSON.stringify({ ok: true, ...result }))
    return 0
  } catch (error) {
    const body = failureBody(error)
    try { (log ?? createAcceptanceLog(join(logDir, 'logs', 'acceptance.jsonl'))).record({ kind: 'restore', action: 'full', outcome: 'error', source: 'cli', message: body.message, code: body.code }) } catch { /* best effort */ }
    if (staged) { try { rmSync(staged.workDir, { recursive: true, force: true }) } catch { /* best effort */ } }
    io.err(JSON.stringify({ ok: false, error: body }))
    return 1
  }
}
