/**
 * Building a course from a folder, as the composer and the chat see it:
 * the web host's folder import API (DEV-95 contract): an uploaded folder
 * `.zip`, a directory under the read-only `BILIMIND_IMPORT_ROOT`, the build
 * status, and stopping a build. The chat still sends the folder as its token
 * (`folder:<uuid>`), never a path.
 */
import { AUTH_COOKIE, apiBaseUrl, authCookieOptions, useApi } from '~/composables/useApi'
import { storageFailureText } from './storage-error'

export type FolderOrigin = 'upload' | 'server' | 'desktop'

/** A folder the host will build a course from. `id` is the token the chat sends. */
export interface FolderSelection {
  id: string
  title: string
  files: number
  ignored?: number
  bytes?: number
  source: FolderOrigin
  /** Server origin only: the relative path under `BILIMIND_IMPORT_ROOT`. */
  path?: string
}

export interface FolderServerDir {
  name: string
  path: string
  files: number
}

/** One directory under `BILIMIND_IMPORT_ROOT`. Absolute paths are never sent. */
export interface FolderServerListing {
  available: boolean
  reason: string | null
  path: string | null
  title: string | null
  files: number
  dirs: FolderServerDir[]
  parent: string | null
}

export interface FolderBuildStatus {
  running: boolean
  building: { id: string; title: string } | null
}

export const FOLDER_ZIP_MAX_BYTES = 50 * 1024 * 1024
export const FOLDER_MAX_FILES = 500
export const FOLDER_MAX_DEPTH = 4
export const FOLDER_READABLE_LABEL = 'PDF, PPTX, DOCX, Markdown, TXT and HTML'

/** A failed folder request with the contract's stable `code` (422s name what was wrong). */
export class FolderRequestError extends Error {
  override readonly name = 'FolderRequestError'

  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
    /** The response body, so a DEV-90 storage failure keeps its `message` and `hint`. */
    readonly data: unknown = null,
  ) {
    super(message)
  }
}

interface UploadReply {
  data?: FolderSelection
  message?: string
  errors?: Record<string, string[]>
  code?: string
  hint?: string
  retryable?: boolean
}

function token(): string | null {
  try {
    return useCookie<string | null>(AUTH_COOKIE, authCookieOptions()).value ?? null
  } catch {
    return null
  }
}

function isAbort(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError'
}

export { isAbort as isFolderAbort }

/** The sentence to show for a failed folder call; 422 messages come from the server's `errors`. */
export function folderErrorText(error: unknown): string {
  const storage = storageFailureText(error)
  if (storage) return storage
  if (error instanceof FolderRequestError) return error.message
  const fields = (error as { errors?: Record<string, string[]> } | null)?.errors
  if (fields && typeof fields === 'object') {
    const first = fields.file?.[0] ?? fields.path?.[0] ?? fields.title?.[0]
    if (first) return first
  }
  const status = (error as { status?: number } | null)?.status
  if (status === 404) return 'Folder import is not available on this server yet.'
  if (status === 401 || status === 419) return 'You have been signed out. Sign in again, then try again.'
  if (status === 413) return 'That .zip is over the 50 MB limit.'
  if (error instanceof Error && error.message && !/^\[?GET|^\[?POST|status code/i.test(error.message)) return error.message
  return 'That request did not go through. Try again.'
}

export function folderErrorStatus(error: unknown): number {
  if (error instanceof FolderRequestError) return error.status
  return (error as { status?: number } | null)?.status ?? 0
}

/** A server-side build that failed with the pipeline's own sentence, or the host's clear refusal. */
export function folderBuildFailure(text: string | null | undefined): string | null {
  const value = (text ?? '').trim()
  return /^I couldn't (?:finish|start) building that course\./i.test(value) ? value : null
}

/**
 * Upload a folder zip, with byte progress and abort. The host unpacks and checks it
 * synchronously, so once the upload reaches 100% the wait is "checking and unpacking".
 */
export function uploadFolderZip(
  file: File,
  options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {},
): Promise<FolderSelection> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${apiBaseUrl().replace(/\/+$/, '')}/companion/folders/upload`)
    xhr.setRequestHeader('Accept', 'application/json')
    const bearer = token()
    if (bearer) xhr.setRequestHeader('Authorization', `Bearer ${bearer}`)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)))
    }
    xhr.upload.onload = () => options.onProgress?.(100)
    xhr.onload = () => {
      let body: UploadReply | null = null
      try {
        body = JSON.parse(xhr.responseText) as UploadReply
      } catch {
        body = null
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.data) {
        options.onProgress?.(100)
        resolve(body.data)
        return
      }
      const said = body?.errors?.file?.[0] ?? body?.errors?.path?.[0] ?? body?.message
      const fallback = xhr.status === 413
        ? 'That .zip is over the 50 MB limit.'
        : xhr.status === 404
          ? 'Folder upload is not available on this server yet.'
          : xhr.status === 401 || xhr.status === 419
            ? 'You have been signed out. Sign in again, then try again.'
            : 'The upload did not go through. Try again.'
      reject(new FolderRequestError(xhr.status === 413 ? 'That .zip is over the 50 MB limit.' : (said || fallback), xhr.status, body?.code ?? null, body))
    }
    xhr.onerror = () => reject(new FolderRequestError('Can\'t reach BiliMind. Check your connection and try again.', 0))
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'))
    const onAbort = () => xhr.abort()
    options.signal?.addEventListener('abort', onAbort, { once: true })
    const settle = () => options.signal?.removeEventListener('abort', onAbort)
    xhr.addEventListener('loadend', settle, { once: true })
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

/** Pick a folder: the server import root by relative path (`''` = root). Null when unavailable. */
export async function pickFolder(relativePath?: string): Promise<FolderSelection | null> {
  return useApi().post<FolderSelection | null>('/companion/folders/pick', relativePath === undefined ? {} : { path: relativePath })
}

/** List one directory under `BILIMIND_IMPORT_ROOT`. */
export async function browseFolderServer(path = ''): Promise<FolderServerListing> {
  return useApi().get<FolderServerListing>('/companion/folders/server', path ? { query: { path } } : undefined)
}

/** Whether a folder build is running right now, and which one. */
export async function getFolderBuildStatus(): Promise<FolderBuildStatus> {
  return useApi().get<FolderBuildStatus>('/companion/folders/status')
}

/** Stop the running folder build. False when nothing was building (404). */
export async function cancelFolderBuild(): Promise<boolean> {
  try {
    await useApi().del('/companion/folders/build')
    return true
  } catch (error) {
    if (folderErrorStatus(error) === 404) return false
    throw error
  }
}
