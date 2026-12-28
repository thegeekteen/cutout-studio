import { defineConfig } from 'vitest/config'

// The tests are about what is in app/core and a few files next to it. None of that needs Nuxt.
export default defineConfig({ test: { testTimeout: 30_000 } })
