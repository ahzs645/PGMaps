import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
// @ts-expect-error A Node script without types; its one export is used as `(inputs?) => string[]`.
import { sharedPathProblems } from '../scripts/check-shared-paths.mjs'

const problems = sharedPathProblems as (inputs?: Record<string, unknown>) => string[]
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

it('holds tsconfig.json and .easignore to shared-paths.json', () => {
  expect(problems()).toEqual([])
})

it('names a path one file has and another lacks', () => {
  const shared = JSON.parse(read('../shared-paths.json'))
  const tsconfig = JSON.parse(read('../tsconfig.json'))
  const added = { id: '@pgmaps/geo-toolkit/new', file: 'packages/new/index.ts' }
  const withNew = { ...shared, modules: [...shared.modules, added], watch: [...shared.watch, 'packages/new'] }
  expect(problems({ shared: withNew, exists: () => true })).toEqual([
    'tsconfig.json: paths has no "@pgmaps/geo-toolkit/new" (shared-paths.json resolves it to ../../packages/new/index.ts).',
    '.easignore leaves out packages/new/index.ts (@pgmaps/geo-toolkit/new): the mini would lack this input.',
    '.easignore leaves out packages/new (a folder Metro watches): the mini would lack this input.',
  ])
  const stale = { compilerOptions: { paths: { ...tsconfig.compilerOptions.paths, '@old/*': ['../../old/*'] } } }
  expect(problems({ tsconfig: stale })).toEqual([
    'tsconfig.json: paths["@old/*"] is not in shared-paths.json (add it there, or remove it).',
  ])
  expect(problems({ easignore: '/*\n!/apps\n' }).some((p) => p.includes('apps/mobile/shared-paths.json'))).toBe(false)
  expect(problems({ easignore: '/*\n' })[0]).toBe(
    '.easignore leaves out apps/mobile/shared-paths.json (metro.config.js reads it): the mini would lack this input.',
  )
})
