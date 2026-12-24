import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyStorageError, requireSpace, spaceAt, StorageError, writeFileAtomic } from '../../companion/merged/shell/src/api/storage.ts'

const dirs: string[] = []
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bm-storage-'))
  dirs.push(dir)
  return dir
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const errno = (code: string) => Object.assign(new Error(`${code}: nope`), { code })

describe('storage failure classification (AC-DATA-08)', () => {
  it('maps a full disk, quota and file-size limits to storage_full (507, retryable)', () => {
    for (const code of ['ENOSPC', 'EDQUOT', 'EFBIG']) {
      expect(classifyStorageError(errno(code))).toMatchObject({ code: 'storage_full', status: 507, retryable: true })
      expect(classifyStorageError(errno(code))?.hint).toMatch(/free disk space/i)
    }
  })

  it('maps permission and read-only failures to storage_denied (not retryable)', () => {
    for (const code of ['EACCES', 'EPERM', 'EROFS']) {
      expect(classifyStorageError(errno(code))).toMatchObject({ code: 'storage_denied', status: 500, retryable: false })
    }
  })

  it('maps I/O failures to storage_io (retryable)', () => {
    for (const code of ['EIO', 'ENOTDIR', 'EISDIR', 'EEXIST', 'EBUSY', 'EMFILE']) {
      expect(classifyStorageError(errno(code))).toMatchObject({ code: 'storage_io', status: 500, retryable: true })
    }
  })

  it('reads node:sqlite errors: a damaged file is storage_corrupt, code 13 is storage_full', () => {
    const dir = temp()
    const bad = join(dir, 'bad.db')
    writeFileSync(bad, 'this is not a sqlite database at all')
    let thrown: unknown = null
    const damaged = new DatabaseSync(bad)
    try { damaged.exec('SELECT 1') } catch (error) { thrown = error } finally { damaged.close() }
    expect(classifyStorageError(thrown)).toMatchObject({ code: 'storage_corrupt', retryable: false, status: 500 })

    expect(classifyStorageError({ code: 'ERR_SQLITE_ERROR', errcode: 13, errstr: 'database or disk is full' })).toMatchObject({ code: 'storage_full', status: 507 })
    expect(classifyStorageError({ code: 'ERR_SQLITE_ERROR', errcode: 8, errstr: 'attempt to write a readonly database' })).toMatchObject({ code: 'storage_denied' })
    expect(classifyStorageError({ code: 'ERR_SQLITE_ERROR', errcode: 10, errstr: 'disk I/O error' })).toMatchObject({ code: 'storage_io' })
    expect(classifyStorageError({ code: 'ERR_SQLITE_ERROR', errcode: 11, errstr: 'database disk image is malformed' })).toMatchObject({ code: 'storage_corrupt' })
    expect(classifyStorageError({ code: 'ERR_SQLITE_ERROR', errcode: 26, errstr: 'file is not a database' })).toMatchObject({ code: 'storage_corrupt' })
    expect(classifyStorageError(new StorageError('storage_full'))).toMatchObject({ code: 'storage_full' })
    expect(classifyStorageError(new Error('plain failure'))).toBeNull()
  })
})

describe('atomic writes', () => {
  it('writes the whole file, replaces an existing one and leaves no temp file behind', () => {
    const dir = temp()
    const target = join(dir, 'sub', 'data.json')
    writeFileAtomic(target, 'first')
    expect(readFileSync(target, 'utf8')).toBe('first')
    writeFileAtomic(target, Buffer.from('second'))
    expect(readFileSync(target, 'utf8')).toBe('second')
    expect(readdirSync(join(dir, 'sub'))).toEqual(['data.json'])
  })

  it('leaves no temp file behind when the write cannot complete', () => {
    const dir = temp()
    // A file where a parent folder should be makes the write fail before anything is created.
    const blocker = join(dir, 'not-a-folder')
    writeFileSync(blocker, 'i am a file')
    expect(() => writeFileAtomic(join(blocker, 'nested', 'data.json'), 'x')).toThrow()
    expect(readFileSync(blocker, 'utf8')).toBe('i am a file')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
    // Replacing a directory path fails at the final rename; the temp file is removed and the directory survives.
    const directory = join(dir, 'a-directory')
    mkdirSync(directory)
    expect(() => writeFileAtomic(directory, 'z')).toThrow()
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
    expect(readdirSync(dir).sort()).toEqual(['a-directory', 'not-a-folder'])
  })

  it('reports free space and refuses an impossible write before starting it', () => {
    const dir = temp()
    const space = spaceAt(dir)
    if (space) {
      expect(space.free_bytes).toBeGreaterThan(0)
      expect(space.total_bytes).toBeGreaterThanOrEqual(space.free_bytes)
    }
    expect(() => requireSpace(dir, Number.MAX_SAFE_INTEGER / 2)).toThrow(StorageError)
    try {
      requireSpace(dir, Number.MAX_SAFE_INTEGER / 2)
    } catch (error) {
      expect(classifyStorageError(error)).toMatchObject({ code: 'storage_full', retryable: true })
    }
  })
})
