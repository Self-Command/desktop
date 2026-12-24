// Entry point: `node apps/web/dist/main.cjs` starts the host; `--log-event` and `--revoke-sessions` are the two
// operational commands the backup/restore runbook and a lost-device response need.
import { resolve, join } from 'node:path'
import { userInfo } from 'node:os'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createWebHost } from './app.ts'
import { createAcceptanceLog } from './log.ts'
import { VERSION } from './version.ts'

const DEFAULT_SPA = join(__dirname, '..', '..', 'companion', 'spa')
const TOKEN = /^[a-z][a-z0-9_.-]{0,40}$/i
const OUTCOMES = new Set(['ok', 'error', 'blocked'])

function dataDirOf(env: NodeJS.ProcessEnv): string {
  return resolve(env.BILIMIND_DATA_DIR?.trim() || './data')
}

function parsePort(raw: string | undefined): number {
  if (!raw || !raw.trim()) return 3000
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`BILIMIND_PORT must be a port number, not "${raw}".`)
  return port
}

function defaultUserName(): string {
  try { return userInfo().username || 'You' } catch { return 'You' }
}

function logEvent(argv: string[], env: NodeJS.ProcessEnv): void {
  const [kind, action, outcome, ...rest] = argv.slice(1)
  const message = rest.join(' ').trim().slice(0, 500)
  if (!kind || !action || !outcome || !TOKEN.test(kind) || !TOKEN.test(action) || !OUTCOMES.has(outcome)) {
    console.error('usage: main.cjs --log-event <kind> <action> <ok|error|blocked> [message]')
    process.exit(2)
  }
  const file = join(dataDirOf(env), 'logs', 'acceptance.jsonl')
  const event = createAcceptanceLog(file).record({ kind, action, outcome, ...(message ? { message } : {}) })
  console.log(JSON.stringify({ ok: true, file, event }))
}

function revokeSessions(env: NodeJS.ProcessEnv): void {
  const file = join(dataDirOf(env), 'companion.db')
  if (!existsSync(file)) {
    console.log(JSON.stringify({ ok: true, revoked: 0, message: 'No database yet; nothing to revoke.' }))
    return
  }
  const db = new DatabaseSync(file)
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()
    if (!table) {
      console.log(JSON.stringify({ ok: true, revoked: 0, message: 'No sessions table yet; nothing to revoke.' }))
      return
    }
    const result = db.prepare('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL').run(new Date().toISOString())
    console.log(JSON.stringify({ ok: true, revoked: Number(result.changes) }))
  } finally {
    db.close()
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const env = process.env
  if (argv[0] === '--log-event') { logEvent(argv, env); return }
  if (argv[0] === '--revoke-sessions') { revokeSessions(env); return }

  const host = env.BILIMIND_HOST?.trim() || '127.0.0.1'
  const port = parsePort(env.BILIMIND_PORT)
  const dataDir = dataDirOf(env)
  const spaDir = env.BILIMIND_SPA_DIR?.trim() ? resolve(env.BILIMIND_SPA_DIR.trim()) : DEFAULT_SPA

  const web = createWebHost({
    dataDir,
    spaDir,
    host,
    port,
    userName: env.BILIMIND_USER_NAME?.trim() || defaultUserName(),
    password: env.BILIMIND_PASSWORD || undefined,
    passwordHash: env.BILIMIND_PASSWORD_HASH || undefined,
    masterKey: env.BILIMIND_MASTER_KEY || undefined,
    trustProxy: env.BILIMIND_TRUST_PROXY === '1',
    cspConnect: (env.BILIMIND_CSP_CONNECT ?? '').split(/\s+/).filter(Boolean),
    version: VERSION,
    accessLog: env.BILIMIND_ACCESS_LOG !== '0',
    integrations: env.BILIMIND_YOUTUBE_API_KEY?.trim() ? { youtubeApiKey: env.BILIMIND_YOUTUBE_API_KEY.trim() } : {},
    importRoot: env.BILIMIND_IMPORT_ROOT?.trim() || null,
    folderWorker: join(__dirname, 'folder-worker.cjs'),
    warn: (message) => console.warn(JSON.stringify({ ts: new Date().toISOString(), level: 'warn', msg: message })),
  })

  await web.listen()
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    level: 'info',
    msg: 'listening',
    url: web.url,
    version: VERSION,
    data_dir: dataDir,
    spa_dir: spaDir,
    vault: web.vault.available ? `encrypted (${web.vault.source})` : 'plaintext 0600 (no master key)',
    password: web.auth.configured ? `configured (${web.passwordSource})` : 'not configured',
  }))

  let stopping = false
  const stop = (signal: string) => {
    if (stopping) process.exit(1)
    stopping = true
    console.log(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'shutting down', signal }))
    void web.close().then(() => process.exit(0), (error) => { console.error(error); process.exit(1) })
  }
  process.on('SIGINT', () => stop('SIGINT'))
  process.on('SIGTERM', () => stop('SIGTERM'))
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'fatal', msg: 'startup failed', error: error instanceof Error ? error.message : String(error) }))
  process.exit(1)
})
