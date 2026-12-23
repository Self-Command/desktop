// SQLite helpers for the backup/restore ops scripts. Uses Node 24's built-in node:sqlite, so the runtime image
// needs no sqlite3 CLI. Commands print JSON on stdout and exit non-zero on failure.
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

function fail(message) {
  console.error(message)
  process.exit(2)
}

function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]).join('; ')
    const version = db.prepare('PRAGMA user_version').get()
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
    const stats = {}
    for (const table of ['rows', 'records', 'sessions']) {
      if (tables.includes(table)) stats[table] = db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
    }
    return { ok: integrity === 'ok', integrity, user_version: Number(Object.values(version ?? {})[0] ?? 0), stats }
  } finally {
    db.close()
  }
}

const [command, ...args] = process.argv.slice(2)

if (command === 'snapshot') {
  const [source, target] = args
  if (!source || !target) fail('usage: sqlite-tool.mjs snapshot <source.db> <target.db>')
  const db = new DatabaseSync(source)
  try {
    db.prepare('VACUUM INTO ?').run(target)
  } finally {
    db.close()
  }
  console.log(JSON.stringify({ ok: true, target }))
} else if (command === 'check') {
  if (!args[0]) fail('usage: sqlite-tool.mjs check <db>')
  const result = inspect(args[0])
  console.log(JSON.stringify(result))
  if (!result.ok) process.exit(1)
} else if (command === 'manifest') {
  const [dbFile, outFile, secrets] = args
  if (!dbFile || !outFile) fail('usage: sqlite-tool.mjs manifest <db> <out.json> <includeSecrets 0|1>')
  const check = inspect(dbFile)
  if (!check.ok) fail(`integrity_check failed: ${check.integrity}`)
  const manifest = {
    format: 'bilimind-backup/1',
    created_at: new Date().toISOString(),
    sqlite_user_version: check.user_version,
    companion_db_sha256: createHash('sha256').update(readFileSync(dbFile)).digest('hex'),
    companion_db_bytes: statSync(dbFile).size,
    stats: check.stats,
    secrets_included: secrets === '1',
    contents: ['companion.db', 'files/', 'config/', 'logs/', 'manifest.json', ...(secrets === '1' ? ['auth.json', 'keys.json'] : [])],
  }
  writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(JSON.stringify({ ok: true, stats: check.stats, sqlite_user_version: check.user_version }))
} else {
  fail('usage: sqlite-tool.mjs snapshot <src> <dst> | check <db> | manifest <db> <out.json> <includeSecrets 0|1>')
}
