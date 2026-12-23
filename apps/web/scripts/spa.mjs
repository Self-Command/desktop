// Build the SPA for the web host in the order the host depends on: merge (exported + overlay), nuxt generate with
// apiBase=/api, then copy to apps/companion/spa. The env override is set here so a Windows shell cannot rewrite /api.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const companion = join(web, '..', 'companion')

function run(args, opts = {}) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: companion, ...opts })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run([join(companion, 'scripts', 'merge.mjs')])
const nuxt = join(companion, 'node_modules', 'nuxt', 'bin', 'nuxt.mjs')
if (!existsSync(nuxt)) {
  console.error(`nuxt is not installed at ${nuxt}; run pnpm install first.`)
  process.exit(1)
}
run([nuxt, 'generate'], { env: { ...process.env, BILIMIND_API_BASE: '/api' } })
run([join(companion, 'scripts', 'spa.mjs')])
