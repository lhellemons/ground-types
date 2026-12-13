import { defineConfig } from 'vitest/config'

/* PROTOTYPE #118 — runs the probes in this directory only. */
export default defineConfig({
  test: {
    include: ['prototypes/118/probe.runtime.ts'],
    typecheck: {
      enabled: true,
      include: ['prototypes/118/**/*.test-d.ts'],
      tsconfig: './prototypes/118/tsconfig.json',
    },
  },
})
