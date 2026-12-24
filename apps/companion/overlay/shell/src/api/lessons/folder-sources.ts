// Which files a folder build will read, how a built course traces back to the folder it came from, and the read-only
// walk used for server-side folders. The ignore rules mirror `listSourceFiles` in @bilimind/engine/course (the same
// list `init` copies from), so the file count a person sees is the set the pipeline reads.
import { lstatSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { SKIP_FILE, SOURCE_EXTS, listSourceFiles, slugify } from '@bilimind/engine/course'

export type FolderOrigin = 'upload' | 'server' | 'desktop'

/** One readable source file: `name` is its flat name in the built course's sources/, `path` is where it came from. */
export interface FolderSource {
  name: string
  path: string
  origin: FolderOrigin
}

const SKIP_DIR = new Set(['node_modules', 'bilimind-out', 'crew', '.codebuddy', '.workbuddy', '.vscode', '__pycache__'])

export const isIgnoredDir = (name: string): boolean => name.startsWith('.') || SKIP_DIR.has(name)
export const isIgnoredFile = (name: string): boolean => SKIP_FILE.test(name)
export const isReadableName = (name: string): boolean => SOURCE_EXTS.has(extname(name).toLowerCase())

/** Readable files under `dir` (depth ≤ 4, ignore rules applied, symlinks skipped), counted up to `max`. */
export function countReadable(dir: string, max = 500): number {
  let count = 0
  const walk = (current: string, depth: number) => {
    if (count >= max) return
    let names: string[]
    try { names = readdirSync(current).sort() } catch { return }
    for (const name of names) {
      if (count >= max) return
      const abs = join(current, name)
      let st
      try { st = lstatSync(abs) } catch { continue }
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) {
        if (depth < 4 && !isIgnoredDir(name)) walk(abs, depth + 1)
        continue
      }
      if (st.isFile() && !isIgnoredFile(name) && isReadableName(name)) count++
    }
  }
  walk(dir, 0)
  return count
}

/** Relative path of the first symbolic link `listSourceFiles` would reach, or null. Server folders must be link-free. */
export function symlinkIn(dir: string): string | null {
  let found: string | null = null
  const walk = (current: string, depth: number) => {
    if (found) return
    let names: string[]
    try { names = readdirSync(current).sort() } catch { return }
    for (const name of names) {
      if (found) return
      const abs = join(current, name)
      let st
      try { st = lstatSync(abs) } catch { continue }
      if (st.isSymbolicLink()) {
        found = relative(dir, abs).split(sep).join('/')
        return
      }
      if (st.isDirectory() && depth < 4 && !isIgnoredDir(name)) walk(abs, depth + 1)
    }
  }
  walk(dir, 0)
  return found
}

/**
 * The flat source name each file gets after `init` copies it into sources/, paired with its original relative path.
 * `init` keeps a basename, or prefixes the containing folders when two files share one (packages/engine/src/course.ts).
 */
export function sourceMapFor(src: string, origin: FolderOrigin, prefix = ''): FolderSource[] {
  const cleanPrefix = prefix.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const used = new Set<string>()
  return listSourceFiles(src).map((abs) => {
    let name = basename(abs)
    if (used.has(name.toLowerCase())) {
      const relDir = relative(src, dirname(abs)).split(sep).filter(Boolean).join('-')
      name = `${slugify(relDir) || 'dup'}-${name}`
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${i}-${basename(abs)}`
    }
    used.add(name.toLowerCase())
    const rel = relative(src, abs).split(sep).filter(Boolean).join('/')
    return { name, path: cleanPrefix ? `${cleanPrefix}/${rel}` : rel, origin }
  })
}
