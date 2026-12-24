// A pid file so a CLI --restore can tell that a running host holds the database and refuse to swap under it.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const fileOf = (dataDir: string): string => join(resolve(dataDir), '.host.pid')

export function writeHostLock(dataDir: string): void {
  writeFileSync(fileOf(dataDir), `${process.pid}\n`, { encoding: 'utf8', mode: 0o600 })
}

export function releaseHostLock(dataDir: string): void {
  const file = fileOf(dataDir)
  try {
    if (existsSync(file) && readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file)
  } catch { /* best effort */ }
}

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The pid of a host still running on this data folder, or null when there is none. */
export function hostRunning(dataDir: string): number | null {
  const file = fileOf(dataDir)
  if (!existsSync(file)) return null
  try {
    const pid = Number(readFileSync(file, 'utf8').trim())
    return alive(pid) ? pid : null
  } catch {
    return null
  }
}
