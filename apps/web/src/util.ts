import { createHash } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'

/** UTC stamp for backup and snapshot names: 20261225T010203Z. */
export function utcStamp(at: Date = new Date()): string {
  return at.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

/** Let the event loop answer progress polls between chunks of a long operation. */
export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

export function sha256File(path: string): string {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024)
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null)
      if (read <= 0) break
      hash.update(buffer.subarray(0, read))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

export const BACKUP_ID = /^bilimind-backup-\d{8}T\d{6}Z(?:-\d+)?\.zip$/

export const isBackupId = (value: unknown): value is string => typeof value === 'string' && BACKUP_ID.test(value)

const BACKUP_NAME = /^bilimind-backup-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z(?:-(\d+))?\.zip$/

export interface BackupOrder {
  /** Milliseconds since the epoch encoded in the name. */
  at: number
  /** Same-second sequence: the unsuffixed name is 0, `-2` is 2, `-10` is 10, so numbers sort by value not text. */
  seq: number
}

export function backupOrderOf(filename: string): BackupOrder | null {
  const match = BACKUP_NAME.exec(filename)
  if (!match) return null
  const [, y, mo, d, h, mi, s, seq] = match
  return { at: Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`), seq: seq ? Number(seq) : 0 }
}

/** The creation time encoded in a backup file name, or null when the name is not one. */
export function backupTimeOf(filename: string): Date | null {
  const order = backupOrderOf(filename)
  return order ? new Date(order.at) : null
}
