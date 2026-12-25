// The host's data-management routes: backup, restore, delete-all, job progress, status. They live beside the
// companion API in app.ts because they own the data root, the host lifecycle and the disk — not the learning domain.
import { accessSync, closeSync, constants, createReadStream, existsSync, fsyncSync, mkdirSync, openSync, rmSync, statSync, unlinkSync, writeSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { requireSpace, spaceAt, StorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { userVersion, type Migration } from '../../companion/merged/shell/src/api/store.ts'
import { JOB_KINDS, JOB_STATES, getJob, listJobs, type JobKind, type JobState } from '../../companion/merged/shell/src/api/jobs.ts'
import { createBackup, envRestoreMaxBytes, listBackups } from './backup.ts'
import { deleteAllData } from './delete.ts'
import { errorBodyOf, HttpError } from './errors.ts'
import { createJobCenter } from './jobs.ts'
import type { AcceptanceLog } from './log.ts'
import { installStaged, preserveSession, rollbackSnapshot, snapshotCurrentData, stageRestore, type CurrentSnapshot, type StagedRestore } from './restore.ts'
import { isBackupId, tick, utcStamp } from './util.ts'

const MAX_JSON_BYTES = 64 * 1024
const MB = 1_048_576

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
const ok = (data: unknown, status = 200): Response => json({ data }, status)

export interface DataFaults {
  /** Tests only: fail right after the restored data is installed but before the store reopens. */
  restoreInstall?: boolean
  /** Tests only: fail right after delete-all's wipe has committed, before the job can report success. */
  deleteAfterWipe?: boolean
}

export interface DataApiDeps {
  dataDir: string
  configDir: string
  backupsDir: string
  version: string
  schemaVersion: number
  /** Tests only: a different migration list, matching createApi's. */
  migrations?: Migration[]
  keep?: number
  maxRestoreBytes?: number
  faults?: DataFaults
  log: AcceptanceLog
  db(): DatabaseSync
  closeStore(): void
  openStore(options?: { seed?: boolean }): void
  /** Make in-flight writer/folder work stale once a delete-all's wipe has committed (the store's epoch moves). */
  invalidateStore?(): void
  sessionOf(token: string | null): { tokenHash: string; expiresAt: string } | null
}

async function readJson(req: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += buffer.length
    if (size > MAX_JSON_BYTES) throw new HttpError(422, 'invalid_request', 'That request body is too large.')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  try {
    const parsed = JSON.parse(text) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, any> : {}
  } catch {
    throw new HttpError(422, 'invalid_request', 'That request could not be read.')
  }
}

export function createDataApi(deps: DataApiDeps) {
  const jobs = createJobCenter(() => deps.db())

  const decodeParam = (value: string): string => {
    try { return decodeURIComponent(value) } catch { throw new HttpError(422, 'invalid_request', 'That request path is not valid.') }
  }

  async function receiveArchive(req: IncomingMessage): Promise<{ archivePath: string; cleanup: () => void }> {
    const maxBytes = deps.maxRestoreBytes ?? envRestoreMaxBytes()
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, 'archive_too_large', `That backup is larger than the ${Math.round(maxBytes / MB)} MB upload limit.`, { hint: 'Restore it from the server backups folder instead, or raise BILIMIND_RESTORE_MAX_BYTES.' })
    }
    mkdirSync(deps.backupsDir, { recursive: true, mode: 0o700 })
    if (Number.isFinite(declared) && declared > 0) requireSpace(deps.dataDir, declared, 64 * MB)
    const partial = join(deps.backupsDir, `.upload-${utcStamp()}-${Math.random().toString(36).slice(2, 8)}.zip.partial`)
    let fd: number | null = openSync(partial, 'w', 0o600)
    let size = 0
    let checkedAt = 0
    try {
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
        size += buffer.length
        if (size > maxBytes) {
          throw new HttpError(413, 'archive_too_large', `That backup is larger than the ${Math.round(maxBytes / MB)} MB upload limit.`, { hint: 'Restore it from the server backups folder instead, or raise BILIMIND_RESTORE_MAX_BYTES.' })
        }
        if (size - checkedAt >= 32 * MB) {
          checkedAt = size
          const space = spaceAt(deps.dataDir)
          if (space && space.free_bytes < 64 * MB) throw new StorageError('storage_full', 'There is no space left on the server to receive the backup. Nothing was changed.')
        }
        let offset = 0
        while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset)
      }
      if (size === 0) throw new HttpError(422, 'invalid_request', 'The upload was empty.')
      fsyncSync(fd)
      closeSync(fd)
      fd = null
    } catch (error) {
      if (fd !== null) { try { closeSync(fd) } catch { /* already failing */ } }
      try { unlinkSync(partial) } catch { /* nothing written */ }
      throw error
    }
    return { archivePath: partial, cleanup: () => { try { unlinkSync(partial) } catch { /* already cleaned */ } } }
  }

  async function startBackup(req: IncomingMessage): Promise<Response> {
    const input = await readJson(req)
    if (input.include_secrets !== undefined && typeof input.include_secrets !== 'boolean') {
      throw new HttpError(422, 'invalid_request', 'include_secrets must be true or false.', { errors: { include_secrets: ['Send true or false.'] } })
    }
    jobs.assertIdle()
    const includeSecrets = input.include_secrets === true
    const job = jobs.start('backup', async (update) => {
      try {
        const result = await createBackup({
          dataDir: deps.dataDir,
          configDir: deps.configDir,
          backupsDir: deps.backupsDir,
          version: deps.version,
          includeSecrets,
          ...(deps.keep !== undefined ? { keep: deps.keep } : {}),
          onProgress: (p) => update({ phase: p.phase, percent: p.percent, bytes_done: p.bytes_done, bytes_total: p.bytes_total, files_done: p.files_done, files_total: p.files_total }),
        })
        deps.log.record({ kind: 'backup', action: 'full', outcome: 'ok', backup_id: result.backup_id, filename: result.filename, bytes: result.size_bytes, files: result.manifest.stats.files, secrets_included: result.manifest.secrets_included })
        return {
          backup_id: result.backup_id,
          filename: result.filename,
          size_bytes: result.size_bytes,
          sha256: result.sha256,
          created_at: result.created_at,
          download_url: `/api/data/backups/${encodeURIComponent(result.filename)}/download`,
          manifest: result.manifest,
        }
      } catch (error) {
        const body = errorBodyOf(error)
        deps.log.record({ kind: 'backup', action: 'full', outcome: 'error', message: body.message, code: body.code })
        throw error
      }
    }, { include_secrets: includeSecrets })
    return json({ data: job }, 202)
  }

  async function startRestore(req: IncomingMessage, token: string | null): Promise<Response> {
    jobs.assertIdle()
    const contentType = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
    let archivePath: string
    let backupId: string | null = null
    let cleanup: (() => void) | null = null
    if (contentType === 'application/json') {
      const body = await readJson(req)
      if (typeof body.backup_id !== 'string' || !isBackupId(body.backup_id)) {
        throw new HttpError(422, 'invalid_request', 'Send the backup_id of a backup listed by GET /api/data/backups.', { errors: { backup_id: ['The backup_id field must name a backup on this server.'] } })
      }
      const candidate = join(deps.backupsDir, body.backup_id)
      if (!existsSync(candidate) || !statSync(candidate).isFile()) throw new HttpError(404, 'backup_not_found', 'That backup is not on this server.')
      archivePath = candidate
      backupId = body.backup_id
    } else if (contentType === 'application/zip' || contentType === 'application/x-zip-compressed' || contentType === 'application/octet-stream' || contentType === '') {
      const uploaded = await receiveArchive(req)
      archivePath = uploaded.archivePath
      cleanup = uploaded.cleanup
    } else {
      throw new HttpError(415, 'unsupported_media_type', 'Send the backup either as JSON {"backup_id": "..."} or as the raw zip bytes (Content-Type: application/zip). Multipart uploads are not accepted.', {
        hint: 'fetch("/api/data/restore", { method: "POST", headers: { "content-type": "application/zip" }, body: file })',
      })
    }

    let job
    try {
      job = jobs.start('restore', async (update) => {
        let staged: StagedRestore | null = null
        try {
          staged = await stageRestore({
            archivePath,
            ...(backupId ? { archiveId: backupId } : {}),
            dataDir: deps.dataDir,
            backupsDir: deps.backupsDir,
            ...(deps.migrations ? { migrations: deps.migrations } : {}),
            onProgress: (p) => update({ phase: p.phase, percent: p.percent, bytes_done: p.bytes_done, bytes_total: p.bytes_total, files_done: p.files_done }),
          })
          update({ phase: 'snapshot_current', percent: 88 })
          await tick()
          const session = deps.sessionOf(token)
          deps.closeStore()
          let snapshot: CurrentSnapshot | null = null
          let installed = false
          try {
            snapshot = snapshotCurrentData({ dataDir: deps.dataDir, configDir: deps.configDir, backupsDir: deps.backupsDir })
            update({ phase: 'install', percent: 92 })
            installStaged(staged, snapshot, { dataDir: deps.dataDir, configDir: deps.configDir })
            installed = true
            if (deps.faults?.restoreInstall) throw new Error('injected restore install fault')
            update({ phase: 'reopen', percent: 97 })
            deps.openStore({ seed: false })
            if (session) preserveSession(deps.db(), session)
            jobs.reload()
          } catch (error) {
            let rollbackNote = ''
            if (snapshot && installed) {
              const rollback = rollbackSnapshot(snapshot, { dataDir: deps.dataDir, configDir: deps.configDir, installed: true })
              rollbackNote = rollback.ok ? ` The previous data was put back from backups/${snapshot.name}.` : ` Rollback was incomplete (${rollback.problems.join('; ')}); the previous data is in backups/${snapshot.name}.`
            }
            try {
              deps.openStore({ seed: false })
            } catch (reopenError) {
              throw new HttpError(500, 'restore_failed', `Restoring failed and the server could not reopen its data: ${reopenError instanceof Error ? reopenError.message : String(reopenError)}.${rollbackNote} Restart the server.`, { retryable: false })
            }
            if (error instanceof HttpError && error.code === 'restore_failed') {
              if (!rollbackNote && snapshot) throw new HttpError(500, 'restore_failed', `${error.message} The previous data was put back from backups/${snapshot.name}.`, { hint: error.hint, retryable: true })
              throw error
            }
            const detail = error instanceof Error ? error.message : String(error)
            throw new HttpError(500, 'restore_failed', `Restoring did not finish: ${detail}.${rollbackNote}`, { hint: 'The previous data is in place. Check disk space and the data folder permissions, then try again.', retryable: true })
          }
          const result = {
            source: backupId ? 'backup_id' : 'upload',
            backup_id: backupId,
            restored_at: new Date().toISOString(),
            files_restored: staged.files,
            bytes_restored: staged.bytes,
            schema_version: staged.schemaVersion,
            migrated_from: staged.migrated ? staged.sourceSchemaVersion : null,
            pre_restore_snapshot: snapshot.name,
          }
          deps.log.record({ kind: 'restore', action: 'full', outcome: 'ok', backup_id: backupId, source: result.source, files: staged.files, bytes: staged.bytes })
          return result
        } catch (error) {
          const body = errorBodyOf(error)
          deps.log.record({ kind: 'restore', action: 'full', outcome: 'error', message: body.message, code: body.code })
          throw error
        } finally {
          cleanup?.()
          if (staged) { try { rmSync(staged.workDir, { recursive: true, force: true }) } catch { /* best effort */ } }
        }
      }, { backup_id: backupId, source: backupId ? 'backup_id' : 'upload' })
    } catch (error) {
      cleanup?.()
      throw error
    }
    return json({ data: job }, 202)
  }

  async function startDelete(req: IncomingMessage, token: string | null): Promise<Response> {
    const input = await readJson(req)
    if (input.confirm !== 'delete-all' && input.confirm !== 'DELETE') {
      throw new HttpError(422, 'confirm_required', 'Deleting all data needs {"confirm":"delete-all"} (or "DELETE") in the request body.', { errors: { confirm: ['Send "delete-all" to confirm.'] } })
    }
    jobs.assertIdle()
    const session = deps.sessionOf(token)
    const job = jobs.start('delete', async (update) => {
      try {
        update({ phase: 'wipe', percent: 5 })
        await tick()
        // Work that started earlier (a lesson write, a block rewrite, a folder build) must stop writing once the
        // tables are gone: it must not bring a job row — or the deleted lesson's title — back after the wipe. Marking
        // it stale only when the wipe commits keeps a failed delete from stranding that work mid-flight: the tables
        // are intact, so it finishes normally.
        const result = deleteAllData({
          db: deps.db(),
          dataDir: deps.dataDir,
          configDir: deps.configDir,
          backupsDir: deps.backupsDir,
          keepSession: session,
          onWiped: () => { deps.invalidateStore?.() },
        })
        if (deps.faults?.deleteAfterWipe) {
          throw new HttpError(500, 'delete_failed', 'Deleting all data did not finish: injected failure after the wipe.', { retryable: true })
        }
        jobs.reload()
        update({ phase: 'cleanup', percent: 95 })
        deps.log.record({ kind: 'data', action: 'delete-all', outcome: 'ok', files: result.deleted.files, bytes: result.deleted.bytes, backups: result.deleted.backups })
        return result
      } catch (error) {
        const body = errorBodyOf(error)
        deps.log.record({ kind: 'data', action: 'delete-all', outcome: 'error', message: body.message, code: body.code })
        throw error
      }
    })
    return json({ data: job }, 202)
  }

  /** The persisted job ledger: GET /api/jobs lists every job (lesson writing and folder builds too), newest first. */
  function handleJobLedger(method: string, path: string, params: URLSearchParams): Response | null {
    if (path === '/jobs') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      const kind = params.get('kind')
      if (kind !== null && !(JOB_KINDS as readonly string[]).includes(kind)) {
        throw new HttpError(422, 'invalid_request', `kind must be one of: ${JOB_KINDS.join(', ')}.`)
      }
      const state = params.get('state')
      if (state !== null && !(JOB_STATES as readonly string[]).includes(state)) {
        throw new HttpError(422, 'invalid_request', `state must be one of: ${JOB_STATES.join(', ')}.`)
      }
      const rawLimit = params.get('limit')
      let limit: number | undefined
      if (rawLimit !== null) {
        limit = Number(rawLimit)
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(422, 'invalid_request', 'limit must be a whole number from 1 to 200.')
      }
      return ok(listJobs(deps.db(), {
        ...(kind ? { kinds: [kind as JobKind] } : {}),
        ...(state ? { state: state as JobState } : {}),
        ...(limit ? { limit } : {}),
      }))
    }
    const match = path.match(/^\/jobs\/([^/]+)$/)
    if (match) {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      const job = getJob(deps.db(), decodeParam(match[1]!))
      if (!job) throw new HttpError(404, 'job_not_found', 'That job was not found.')
      return ok(job)
    }
    return null
  }

  function status(): Record<string, unknown> {
    const space = spaceAt(deps.dataDir)
    let writable = true
    try { accessSync(deps.dataDir, constants.W_OK) } catch { writable = false }
    let dbBytes = 0
    try { dbBytes = statSync(join(deps.dataDir, 'companion.db')).size } catch { dbBytes = 0 }
    const backups = listBackups(deps.backupsDir)
    let schemaVersion = deps.schemaVersion
    try { schemaVersion = userVersion(deps.db()) } catch { /* report the build's version when the database is unhappy */ }
    return {
      version: deps.version,
      schema_version: schemaVersion,
      storage: { free_bytes: space?.free_bytes ?? null, total_bytes: space?.total_bytes ?? null, writable },
      backups: { count: backups.length, total_bytes: backups.reduce((n, backup) => n + backup.size_bytes, 0) },
      database: { bytes: dbBytes },
      active_job: jobs.active(),
    }
  }

  function downloadBackup(id: string): Response {
    if (!isBackupId(id)) throw new HttpError(422, 'invalid_request', 'That backup id is not valid.')
    const file = join(deps.backupsDir, id)
    let size: number
    try {
      const info = statSync(file)
      if (!info.isFile()) throw new Error('not a file')
      size = info.size
    } catch {
      throw new HttpError(404, 'backup_not_found', 'That backup was not found on this server.')
    }
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      status: 200,
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${id}"`,
        'content-length': String(size),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  async function handle(req: IncomingMessage, method: string, path: string, token: string | null): Promise<Response | null> {
    if (path !== '/data' && !path.startsWith('/data/')) return null

    if (path === '/data/status') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return ok(status())
    }
    if (path === '/data/jobs') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return ok(jobs.list())
    }
    const jobMatch = path.match(/^\/data\/jobs\/([^/]+)$/)
    if (jobMatch) {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      const job = jobs.get(decodeParam(jobMatch[1]!))
      if (!job) throw new HttpError(404, 'job_not_found', 'That job was not found.')
      return ok(job)
    }
    if (path === '/data/backups') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return ok(listBackups(deps.backupsDir))
    }
    const download = path.match(/^\/data\/backups\/([^/]+)\/download$/)
    if (download) {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return downloadBackup(decodeParam(download[1]!))
    }
    if (path === '/data/backup') {
      if (method !== 'POST') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return startBackup(req)
    }
    if (path === '/data/restore') {
      if (method !== 'POST') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return startRestore(req, token)
    }
    if (path === '/data/delete') {
      if (method !== 'POST') throw new HttpError(405, 'invalid_request', 'Method not allowed.')
      return startDelete(req, token)
    }
    throw new HttpError(404, 'invalid_request', 'Not found.')
  }

  return { handle, jobs, handleJobLedger }
}
