// The web host as one CommonJS bundle: node apps/web/dist/main.cjs. It reads the companion API and static helpers from
// merged/ (run merge first), with the same esbuild settings as the companion shell build.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const companion = join(web, '..', 'companion')
const merged = join(companion, 'merged', 'shell', 'src', 'api', 'handler.ts')
if (!existsSync(merged)) {
  const run = spawnSync(process.execPath, [join(companion, 'scripts', 'merge.mjs')], { stdio: 'inherit' })
  if (run.status !== 0) process.exit(run.status ?? 1)
}

const dist = join(web, 'dist')
const minify = process.argv.includes('--minify')
rmSync(dist, { recursive: true, force: true })

// companion/time.ts names its day words through app/utils/i18n.ts, which needs Vite and Nuxt; the host gets the
// English-only stand-in instead (same as scripts/build.mjs in the companion).
const i18nShell = {
  name: 'i18n-shell',
  setup(b) {
    b.onResolve({ filter: /[\\/]utils[\\/]i18n(\.ts)?$/ }, () => ({ path: join(companion, 'merged', 'shell', 'src', 'i18n-shell.ts') }))
  },
}

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
  minifyWhitespace: minify,
  minifySyntax: minify,
  external: ['bufferutil', 'utf-8-validate'],
  // ESM deps read import.meta.url (unpdf, the engine's own dir): give the CJS bundle a real file URL.
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '__bmImportMetaUrl' },
  banner: { js: "var __bmImportMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
  logOverride: { 'empty-import-meta': 'silent' },
  plugins: [i18nShell],
}

await build({ ...common, entryPoints: [join(web, 'src', 'main.ts')], outfile: join(dist, 'main.cjs') })
// The folder pipeline (runPipeline) runs in its own forked Node process, like the desktop's utilityProcess worker.
await build({ ...common, entryPoints: [join(web, 'src', 'folder-worker.ts')], outfile: join(dist, 'folder-worker.cjs') })

for (const name of ['main.cjs', 'folder-worker.cjs']) console.log(`dist/${name} ${Math.round(statSync(join(dist, name)).size / 1024)} KB`)
