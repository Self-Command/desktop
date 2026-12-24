import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The tests run the main process's API, so they get its English-only i18n too (see scripts/build.mjs).
export default defineConfig({
  resolve: {
    alias: [{ find: /^.*[\\/]utils[\\/]i18n(\.ts)?$/, replacement: fileURLToPath(new URL('./merged/shell/src/i18n-shell.ts', import.meta.url)) }],
  },
  // Each test drives the full in-process API (SQLite, HTTP fake provider, streaming). On a slow
  // Windows CI runner tests have passed 15 s and setup hooks (same work) have passed the 10 s
  // default, so both get 30 s; a real hang still trips the limit.
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
})
