// Regression guard for B-1 (DEV-42): restore.sh must keep the live acceptance log so events written after
// the backup archive was packaged — `backup:full:ok` and anything after it — survive a same-environment
// restore; a fresh data root (no live log) installs the archive's log instead. Runs the real ops scripts
// from deploy/scripts; skips where a POSIX shell with tar/sha256sum is not available.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const scripts = join(repo, 'deploy', 'scripts')
const hasShell = spawnSync('sh', ['-c', 'command -v tar >/dev/null 2>&1 && command -v sha256sum >/dev/null 2>&1 && command -v awk >/dev/null 2>&1 && command -v mktemp >/dev/null 2>&1 && command -v node >/dev/null 2>&1']).status === 0

const fwd = (p: string) => p.replace(/\\/g, '/')

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'bm-restore-logs-'))
  tempDirs.push(root)
  // Stands in for apps/web/dist/main.cjs `--log-event`: appends one JSON line to the data root's log.
  const fakeMain = join(root, 'fake-main.cjs')
  writeFileSync(fakeMain, [
    "const { appendFileSync, mkdirSync } = require('node:fs')",
    "const { join } = require('node:path')",
    'const [, , flag, kind, action, outcome] = process.argv',
    "if (flag !== '--log-event') process.exit(2)",
    "const dir = join(process.env.BILIMIND_DATA_DIR ?? '', 'logs')",
    'mkdirSync(dir, { recursive: true })',
    `appendFileSync(join(dir, 'acceptance.jsonl'), JSON.stringify({ kind, action, outcome, at: new Date().toISOString() }) + '\\n')`,
  ].join('\n'))
  const data = join(root, 'data')
  mkdirSync(join(data, 'logs'), { recursive: true })
  writeFileSync(join(data, 'logs', 'acceptance.jsonl'), [
    JSON.stringify({ kind: 'server', action: 'start', outcome: 'ok', at: '2026-01-01T00:00:00.000Z' }),
    JSON.stringify({ kind: 'auth', action: 'login', outcome: 'ok', at: '2026-01-01T00:00:01.000Z' }),
  ].join('\n') + '\n')
  const db = new DatabaseSync(join(data, 'companion.db'))
  db.exec("CREATE TABLE rows (id INTEGER PRIMARY KEY, value TEXT); INSERT INTO rows (value) VALUES ('before-backup');")
  db.close()
  const run = (script: string, args: string[]) => spawnSync('sh', [fwd(join(scripts, script)), ...args], {
    cwd: repo,
    env: { ...process.env, BILIMIND_MAIN: fwd(fakeMain) },
    encoding: 'utf8',
  })
  const logEvent = (dataDir: string, kind: string, action: string, outcome: string) => {
    const res = spawnSync(process.execPath, [fakeMain, '--log-event', kind, action, outcome], { env: { ...process.env, BILIMIND_DATA_DIR: dataDir }, encoding: 'utf8' })
    expect(res.status, res.stderr).toBe(0)
  }
  const tags = (file: string) => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => {
    const event = JSON.parse(line) as { kind: string; action: string; outcome: string }
    return `${event.kind}:${event.action}:${event.outcome}`
  })
  return { root, data, run, logEvent, tags }
}

// The archive path backup.sh prints is a POSIX path in the shell's view of the data root.
function backup(run: (script: string, args: string[]) => ReturnType<typeof spawnSync>, data: string): string {
  const result = run('backup.sh', ['--data-dir', fwd(data)])
  expect(result.status, String(result.stderr)).toBe(0)
  return String(result.stdout).trim().split('\n').at(-1)!
}

const describeShell = hasShell ? describe : describe.skip

describeShell('restore.sh keeps the live acceptance log (B-1 regression)', () => {
  it('same environment: backup:full:ok and post-backup events survive a restore, business data rolls back', () => {
    const { data, run, logEvent, tags } = fixture()
    const archive = backup(run, data)
    const liveLog = join(data, 'logs', 'acceptance.jsonl')
    expect(tags(liveLog)).toEqual(['server:start:ok', 'auth:login:ok', 'backup:full:ok'])

    logEvent(data, 'test', 'post-backup', 'ok')
    const db = new DatabaseSync(join(data, 'companion.db'))
    db.exec("INSERT INTO rows (value) VALUES ('after-backup');")
    db.close()

    const restored = run('restore.sh', [archive, '--data-dir', fwd(data)])
    expect(restored.status, String(restored.stderr)).toBe(0)

    expect(tags(liveLog)).toEqual(['server:start:ok', 'auth:login:ok', 'backup:full:ok', 'test:post-backup:ok', 'restore:full:ok'])

    const backups = join(data, 'backups')
    const snapshot = readdirSync(backups).find((name) => name.startsWith('pre-restore-'))
    expect(snapshot).toBeTruthy()
    expect(tags(join(backups, snapshot!, 'logs', 'acceptance.jsonl'))).toEqual(['server:start:ok', 'auth:login:ok', 'backup:full:ok', 'test:post-backup:ok'])

    const check = new DatabaseSync(join(data, 'companion.db'), { readOnly: true })
    try {
      const values = check.prepare('SELECT value FROM rows ORDER BY id').all().map((row) => Object.values(row)[0])
      expect(values).toEqual(['before-backup'])
    } finally {
      check.close()
    }
  })

  it('fresh environment: installs the archive log and appends restore:full:ok only', () => {
    const { root, data, run, logEvent, tags } = fixture()
    const archive = backup(run, data)
    logEvent(data, 'test', 'post-backup', 'ok')

    const fresh = join(root, 'fresh')
    mkdirSync(fresh, { recursive: true })
    const restored = run('restore.sh', [archive, '--data-dir', fwd(fresh)])
    expect(restored.status, String(restored.stderr)).toBe(0)

    expect(tags(join(fresh, 'logs', 'acceptance.jsonl'))).toEqual(['server:start:ok', 'auth:login:ok', 'restore:full:ok'])
    expect(spawnSync('sh', ['-c', 'test -f "$1"', 'sh', archive]).status).toBe(0)
    const check = new DatabaseSync(join(fresh, 'companion.db'), { readOnly: true })
    try {
      expect(check.prepare('SELECT count(*) AS n FROM rows').get()).toEqual({ n: 1 })
    } finally {
      check.close()
    }
  })
})
