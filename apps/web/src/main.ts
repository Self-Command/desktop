// Entry point: `node apps/web/dist/main.cjs` starts the host; `--log-event`, `--revoke-sessions`, `--backup` and
// `--restore` are the operational commands the backup/restore runbook and a lost-device response need.
import { join, resolve } from 'node:path'
import { userInfo } from 'node:os'
import { createWebHost } from './app.ts'
import { backupCommand, dataDirOf, logEventCommand, restoreCommand, revokeSessionsCommand } from './cli.ts'
import { errorBodyOf } from './errors.ts'
import { VERSION } from './version.ts'

const DEFAULT_SPA = join(__dirname, '..', '..', 'companion', 'spa')

function parsePort(raw: string | undefined): number {
  if (!raw || !raw.trim()) return 3000
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`BILIMIND_PORT must be a port number, not "${raw}".`)
  return port
}

function defaultUserName(): string {
  try { return userInfo().username || 'You' } catch { return 'You' }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const env = process.env
  if (argv[0] === '--log-event') { process.exitCode = logEventCommand(argv, env); return }
  if (argv[0] === '--revoke-sessions') { process.exitCode = revokeSessionsCommand(argv, env); return }
  if (argv[0] === '--backup') { process.exitCode = await backupCommand(argv, env); return }
  if (argv[0] === '--restore') { process.exitCode = await restoreCommand(argv, env); return }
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
  const body = errorBodyOf(error)
  const raw = error instanceof Error ? error.message : String(error)
  const message = body.code === 'internal' ? raw : body.message
  console.error(JSON.stringify({
    ts: new Date().toISOString(),
    level: 'fatal',
    msg: 'startup failed',
    error: message,
    ...(body.code !== 'internal' ? { code: body.code, retryable: body.retryable } : {}),
    ...(body.hint ? { hint: body.hint } : {}),
  }))
  process.exit(1)
})
