// The web host's FolderDeps: a read-only BILIMIND_IMPORT_ROOT for picking a server folder, and the engine pipeline
// in a forked Node worker (the desktop's dialog + utilityProcess equivalents). Nothing under the import root is
// written; the worker copies sources into the data root before building.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { BilimindError } from '@bilimind/engine/contracts'
import type { FolderDeps, ServerDir, ServerListing } from '../../companion/merged/shell/src/api/lessons/folder.ts'
import { countReadable, isIgnoredDir, symlinkIn } from '../../companion/merged/shell/src/api/lessons/folder-sources.ts'
import { Invalid } from '../../companion/merged/shell/src/api/rules.ts'

const KEY_ENV: Record<string, string> = { deepseek: 'DEEPSEEK_API_KEY', openrouter: 'OPENROUTER_API_KEY' }
const NOT_CONFIGURED = 'BILIMIND_IMPORT_ROOT is not set.'

export interface WebFolderOptions {
  /** Absolute or relative path of the read-only server import root; null/'' when not configured. */
  importRoot?: string | null
  dataDir: string
  configDir: string
  /** Built folder-worker.cjs beside the host bundle. */
  workerPath: string
  warn?: (message: string) => void
}

export function webFolderDeps(options: WebFolderOptions): FolderDeps {
  const rawRoot = options.importRoot?.trim() || null
  let root: string | null = null
  let reason: string | null = rawRoot ? null : NOT_CONFIGURED
  if (rawRoot) {
    try {
      const resolved = resolve(rawRoot)
      if (!statSync(resolved).isDirectory()) reason = 'BILIMIND_IMPORT_ROOT is not a directory.'
      else root = realpathSync(resolved)
    } catch {
      reason = 'BILIMIND_IMPORT_ROOT is not a readable directory.'
    }
    if (!root) options.warn?.(`server folder import is unavailable: ${reason}`)
  }

  const inside = (candidate: string): boolean => {
    if (!root) return false
    const base = root.endsWith(sep) ? root : `${root}${sep}`
    return candidate === root || candidate.startsWith(base)
  }

  const invalidPath = (message = 'That folder path is not valid.') => new Invalid({ path: [message] }, 'path_invalid')

  /** Resolve a relative path under the root without following symlinks; throws 422 with a stable code. */
  function resolveDir(relativePath: string): string {
    if (!root) throw invalidPath()
    if (relativePath.includes('\\') || relativePath.includes('\0') || relativePath.startsWith('/') || /^[A-Za-z]:/.test(relativePath)) throw invalidPath()
    const parts = relativePath ? relativePath.split('/') : []
    if (parts.some((part) => !part || part === '.' || part === '..')) throw invalidPath()
    let current = root
    for (const part of parts) {
      current = join(current, part)
      let st
      try { st = lstatSync(current) } catch { throw new Invalid({ path: ['That folder is not available on the server.'] }, 'not_found') }
      if (st.isSymbolicLink()) throw new Invalid({ path: ['The folder path contains a symbolic link, which is not allowed.'] }, 'symlink')
    }
    const target = resolve(root, ...parts)
    if (!inside(target)) throw invalidPath('That folder is not inside the import root.')
    let real: string
    try { real = realpathSync(target) } catch { throw new Invalid({ path: ['That folder is not available on the server.'] }, 'not_found') }
    if (!inside(real)) throw invalidPath('That folder is not inside the import root.')
    try {
      if (!statSync(real).isDirectory()) throw new Invalid({ path: ['That path is not a folder.'] }, 'not_found')
    } catch (error) {
      if (error instanceof Invalid) throw error
      throw new Invalid({ path: ['That folder is not available on the server.'] }, 'not_found')
    }
    return real
  }

  let proc: ChildProcess | null = null

  return {
    async pick() {
      if (!root) return null
      return resolveDir('')
    },

    async pickAt(relativePath: string) {
      if (!root) return null
      const dir = resolveDir(relativePath)
      if (symlinkIn(dir)) throw new Invalid({ path: ['The folder contains a symbolic link, which is not allowed.'] }, 'symlink')
      return dir
    },

    async browse(relativePath: string): Promise<ServerListing> {
      if (!root) {
        return { available: false, reason: reason ?? NOT_CONFIGURED, path: null, title: null, files: 0, dirs: [], parent: null }
      }
      const dir = resolveDir(relativePath)
      let entries: string[] = []
      try { entries = readdirSync(dir).sort() } catch { entries = [] }
      const dirs: ServerDir[] = []
      for (const name of entries) {
        if (isIgnoredDir(name)) continue
        const abs = join(dir, name)
        let st
        try { st = lstatSync(abs) } catch { continue }
        if (st.isSymbolicLink() || !st.isDirectory()) continue
        dirs.push({ name, path: relativePath ? `${relativePath}/${name}` : name, files: countReadable(abs) })
      }
      const parent = relativePath === '' ? null : relativePath.includes('/') ? relativePath.slice(0, relativePath.lastIndexOf('/')) : ''
      const title = relativePath ? relativePath.split('/').pop()! : (basename(root) || 'import root')
      return { available: true, reason: null, path: relativePath, title, files: countReadable(dir), dirs, parent }
    },

    build({ src, sentence, outRoot, config, progress }) {
      return new Promise((resolveBuild, rejectBuild) => {
        if (!existsSync(options.workerPath)) {
          rejectBuild(new BilimindError('The folder build worker is not built. Build the web host first.'))
          return
        }
        mkdirSync(outRoot, { recursive: true })
        const env: Record<string, string> = {}
        for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
        delete env.ELECTRON_RUN_AS_NODE
        env.BILIMIND_HOME = options.configDir
        env.BILIMIND_FREE = '0'
        env.BILIMIND_NO_ENV_LOCAL = '1'
        env.BILIMIND_PROVIDER = config.provider
        env.BILIMIND_BASE_URL = config.baseUrl
        env.BILIMIND_MODEL_FAST = config.models.fast
        env.BILIMIND_MODEL_SMART = config.models.reasoning
        if (KEY_ENV[config.provider]) env[KEY_ENV[config.provider]!] = config.apiKey
        let child: ChildProcess
        try {
          child = fork(options.workerPath, [], { cwd: outRoot, env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
        } catch {
          rejectBuild(new BilimindError('The build worker could not be started.'))
          return
        }
        proc = child
        let finished = false
        const finish = (work: () => void) => {
          if (finished) return
          finished = true
          if (proc === child) proc = null
          work()
        }
        child.on('message', (raw: unknown) => {
          const m = raw && typeof raw === 'object' ? raw as { type?: string; text?: string; course?: string; message?: string } : {}
          if (m.type === 'progress' && m.text) progress(m.text)
          if (m.type === 'done' && m.course) finish(() => resolveBuild({ course: m.course! }))
          if (m.type === 'error') finish(() => rejectBuild(new BilimindError(m.message ?? 'The build stopped.')))
        })
        child.on('error', (error) => finish(() => rejectBuild(new BilimindError(`The build worker could not start: ${error.message}`))))
        child.on('exit', () => finish(() => rejectBuild(new BilimindError('The build was stopped before it finished.'))))
        child.send({ type: 'start', src, sentence, outRoot, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, config })
      })
    },

    stop() {
      proc?.kill()
    },
  }
}
