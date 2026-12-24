import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Tests run in Node against the pure modules and the road designer's own code in ../../src. The aliases are the
// module ids and prefixes Metro resolves, read from the same list (shared-paths.json).
const shared = JSON.parse(readFileSync(new URL('./shared-paths.json', import.meta.url), 'utf8')) as {
  modules: { id: string; file: string; only?: 'types' | 'runtime' }[]
  prefixes: { id: string; dir: string }[]
}
const fromRepo = (relative: string) => fileURLToPath(new URL('../../' + relative, import.meta.url))
const exact = (id: string) => new RegExp('^' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')

export default defineConfig({
  resolve: {
    // Shared chart hooks must use the app renderer's React, just as in Metro.
    dedupe: ['react'],
    alias: [
      ...shared.modules
        .filter((m) => m.only !== 'types')
        .map((m) => ({ find: exact(m.id), replacement: fromRepo(m.file) })),
      // `@/x` is `../../src/x`.
      ...shared.prefixes.map((p) => ({ find: p.id.replace(/\/$/, ''), replacement: fromRepo(p.dir) })),
      // Some tests load the website's own readers to check a round trip, and those use toolkit modules the app does
      // not. One the app loads and the list lacks is found by `unlistedImports` (test/sharedPaths.test.ts).
      { find: '@pgmaps/geo-toolkit', replacement: fromRepo('packages/geo-toolkit/src') },
    ],
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
})
