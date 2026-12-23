import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The host runs the companion API from merged/, so the tests need the same English-only i18n stand-in as the
// companion's own vitest config.
export default defineConfig({
  resolve: {
    alias: [{ find: /^.*[\\/]utils[\\/]i18n(\.ts)?$/, replacement: fileURLToPath(new URL('../companion/merged/shell/src/i18n-shell.ts', import.meta.url)) }],
  },
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
