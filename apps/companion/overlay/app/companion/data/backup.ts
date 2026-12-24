/**
 * The host's data-management API (`/api/data/*`): full backup, restore, delete-all and
 * the jobs that run them. Every long operation returns a Job; the screen polls
 * `GET /data/jobs/:id` until it reaches a terminal state. Downloads and uploads carry
 * the bearer header, so they go through fetch/XHR + Blob instead of a plain link.
 */
import { ApiError, AUTH_COOKIE, authCookieOptions, toApiError } from '~/composables/useApi'

export interface DataErrorBody {
  code: string
  message: string
  hint?: string
  retryable: boolean
  errors?: Record<string, string[]>
}

export interface DataJobProgress {
  percent: number
  bytes_done: number
  bytes_total: number
  files_done: number
  files_total: number
}

export interface BackupResult {
  backup_id: string
  filename: string
  size_bytes: number
  sha256: string
  created_at: string
  download_url: string
  manifest?: { format?: string; secrets_included?: boolean; stats?: Record<string, number> }
}

export interface RestoreResult {
  source: 'backup_id' | 'upload'
  backup_id: string | null
  restored_at: string
  files_restored: number
  bytes_restored: number
  schema_version: number
  migrated_from: number | null
  pre_restore_snapshot: string
}

export interface DeleteResult {
  deleted_at: string
  deleted: { files: number; bytes: number; backups: number }
  kept: string[]
  irreversible: true
}

export interface DataJob {
  id: string
  kind: 'backup' | 'restore' | 'delete'
  state: 'running' | 'ready' | 'done' | 'failed'
  phase: string
  progress: DataJobProgress
  started_at: string
  finished_at: string | null
  result: BackupResult | RestoreResult | DeleteResult | null
  error: DataErrorBody | null
}

export interface BackupEntry {
  backup_id: string
  filename: string
  size_bytes: number
  created_at: string
  sha256: string
}

export interface DataStatus {
  version: string
  schema_version: number
  storage: { free_bytes: number | null; total_bytes: number | null; writable: boolean }
  backups: { count: number; total_bytes: number }
  database: { bytes: number }
  active_job: DataJob | null
}

export function isTerminal(job: DataJob): boolean {
  return job.state !== 'running'
}

/** The failure a job ended with, or a generic one for a response that lost its shape. */
export function jobFailure(job: DataJob): DataErrorBody {
  return job.error ?? { code: 'internal', message: 'That operation did not finish.', retryable: true }
}

/** Normalise any thrown failure (an ApiError from `/data/*`, a job error, the network) to the host's error shape. */
export function dataFailure(error: unknown): DataErrorBody {
  const apiError = toApiError(error)
  const body = apiError.data as Partial<DataErrorBody> | null
  if (body && typeof body === 'object' && typeof body.message === 'string') {
    return {
      code: typeof body.code === 'string' ? body.code : '',
      message: body.message,
      ...(typeof body.hint === 'string' ? { hint: body.hint } : {}),
      retryable: body.retryable !== false,
      ...(body.errors ? { errors: body.errors } : {}),
    }
  }
  return {
    code: '',
    message: apiError.message,
    retryable: apiError.status === 0 || apiError.status >= 500,
  }
}

function filenameFrom(header: string | null): string | null {
  if (!header) return null
  const quoted = /filename="([^"]+)"/.exec(header)
  if (quoted?.[1]) return quoted[1]
  const bare = /filename=([^;]+)/.exec(header)
  return bare?.[1]?.trim() || null
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useDataApi() {
  const api = useApi()
  const auth = useAuth()
  const route = useRoute()
  const token = useCookie<string | null>(AUTH_COOKIE, authCookieOptions())

  async function getJob(id: string): Promise<DataJob> {
    return api.get<DataJob>(`/data/jobs/${encodeURIComponent(id)}`)
  }

  async function listJobs(): Promise<DataJob[]> {
    return api.get<DataJob[]>('/data/jobs')
  }

  async function listBackups(): Promise<BackupEntry[]> {
    return api.get<BackupEntry[]>('/data/backups')
  }

  async function status(): Promise<DataStatus> {
    return api.get<DataStatus>('/data/status')
  }

  async function startBackup(includeSecrets = false): Promise<DataJob> {
    return api.post<DataJob>('/data/backup', { include_secrets: includeSecrets })
  }

  async function startRestoreBackup(backupId: string): Promise<DataJob> {
    return api.post<DataJob>('/data/restore', { backup_id: backupId })
  }

  async function startDelete(): Promise<DataJob> {
    return api.post<DataJob>('/data/delete', { confirm: 'delete-all' })
  }

  /** Poll a job until it is `ready`, `done` or `failed`; each answer goes to `onUpdate`. */
  async function waitForJob(
    id: string,
    onUpdate?: (job: DataJob) => void,
    options: { signal?: AbortSignal } = {},
  ): Promise<DataJob> {
    for (;;) {
      if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const job = await getJob(id)
      onUpdate?.(job)
      if (isTerminal(job)) return job
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          options.signal?.removeEventListener('abort', onAbort)
          resolve()
        }, 400)
        const onAbort = (): void => {
          clearTimeout(timer)
          reject(new DOMException('Aborted', 'AbortError'))
        }
        options.signal?.addEventListener('abort', onAbort, { once: true })
      })
    }
  }

  /** Upload a backup zip as the raw body (`Content-Type: application/zip`), reporting upload progress. */
  function uploadRestore(file: File, onUploadProgress?: (percent: number) => void): Promise<DataJob> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${api.url('/data/restore')}?filename=${encodeURIComponent(file.name)}`, true)
      xhr.setRequestHeader('Content-Type', 'application/zip')
      xhr.setRequestHeader('Accept', 'application/json')
      const value = token.value
      if (value) xhr.setRequestHeader('Authorization', `Bearer ${value}`)
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onUploadProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)))
        }
      }
      xhr.onload = () => {
        let body: unknown = null
        try {
          body = xhr.responseText ? JSON.parse(xhr.responseText) : null
        } catch {
          body = null
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          const wrapped = body as { data?: DataJob } | DataJob | null
          const job = wrapped && typeof wrapped === 'object' && 'data' in wrapped ? wrapped.data : wrapped
          if (job && typeof job === 'object' && typeof (job as DataJob).id === 'string') {
            resolve(job as DataJob)
            return
          }
          reject(new ApiError('The restore did not start.', xhr.status))
          return
        }
        const failure = (body ?? {}) as Partial<DataErrorBody>
        const message = typeof failure.message === 'string' ? failure.message : `The restore failed (${xhr.status}).`
        reject(new ApiError(message, xhr.status, failure.errors ?? {}, body))
      }
      xhr.onerror = () => reject(new ApiError("Can't reach the BiliMind API. Is the backend running?", 0))
      xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
      xhr.send(file)
    })
  }

  /** Download a stored backup with the bearer header and hand it to the browser. */
  async function downloadBackup(backupId: string, fallbackName?: string): Promise<string> {
    const value = token.value
    const response = await fetch(api.url(`/data/backups/${encodeURIComponent(backupId)}/download`), {
      headers: value ? { Authorization: `Bearer ${value}` } : undefined,
      cache: 'no-store',
    })
    if (response.status === 401) {
      auth.clear()
      await navigateTo({ path: '/login', query: { next: route.fullPath } })
      throw new ApiError('Sign in to continue.', 401)
    }
    if (!response.ok) {
      let body: unknown = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      const failure = (body ?? {}) as Partial<DataErrorBody>
      const message = typeof failure.message === 'string' ? failure.message : `The backup could not be downloaded (${response.status}).`
      throw new ApiError(message, response.status, failure.errors ?? {}, body)
    }
    const blob = await response.blob()
    const filename = filenameFrom(response.headers.get('content-disposition')) ?? fallbackName ?? backupId
    saveBlob(blob, filename)
    return filename
  }

  return {
    getJob,
    listJobs,
    listBackups,
    status,
    startBackup,
    startRestoreBackup,
    startDelete,
    waitForJob,
    uploadRestore,
    downloadBackup,
  }
}
