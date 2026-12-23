import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The tests run the main process's API, so they get its English-only i18n too (see scripts/build.mjs).
export default defineConfig({
  resolve: {
    alias: [{ find: /^.*[\\/]utils[\\/]i18n(\.ts)?$/, replacement: fileURLToPath(new URL('./merged/shell/src/i18n-shell.ts', import.meta.url)) }],
  },
  // Each test drives the full in-process API (SQLite, HTTP fake provider, streaming); under
  // Windows CI runner load single tests have taken 6-9 s and tripped the 5 s default.
  test: { testTimeout: 15_000 },
})
