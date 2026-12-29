import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SOURCE_SCANS, aliasImports, planChecks } from './plan.mjs'

const context = {
  roadDesign: ['src/pages/dev-forestry-roads/', 'src/lib/', 'src/components/', 'packages/legal-rules/'],
  mobileImports: ['src/pages/dev-forestry-roads/fieldReview.ts', 'src/pages/dev-forestry-roads/types.ts'],
  mobileInstalled: true,
  nodeTests: ['scripts/build-engines.test.mjs', 'scripts/check-changed/plan.test.mjs'],
}

const names = (plan) => plan.steps.map((step) => step.name)
const step = (plan, name) => plan.steps.find((s) => s.name === name)
const skip = (plan, name) => plan.skipped.find((s) => s.name === name)

test('a page source gets lint, format, the core check and its related tests', () => {
  const plan = planChecks(['src/pages/dev-forestry/runFigures.ts'], context)
  assert.deepEqual(names(plan), ['eslint', 'prettier', 'typecheck:core', 'vitest'])
  assert.deepEqual(step(plan, 'eslint').args.slice(-1), ['src/pages/dev-forestry/runFigures.ts'])
  assert.ok(step(plan, 'vitest').args.includes('src/pages/dev-forestry/runFigures.ts'))
  assert.match(skip(plan, 'road-design:check-boundary').why, /nothing changed/)
  assert.match(skip(plan, 'apps/mobile tests').why, /nothing changed/)
})

test('the source scans run whatever changed, even nothing', () => {
  const plan = planChecks([], context)
  assert.deepEqual(names(plan), ['vitest'])
  for (const scan of SOURCE_SCANS) assert.ok(step(plan, 'vitest').args.includes(scan.test), scan.test)
})

test('markdown is never formatted or linted', () => {
  const plan = planChecks(['docs/app-updates-and-caching.md', 'AGENTS.md', 'src/pages/help/notes.md'], context)
  assert.equal(step(plan, 'prettier'), undefined)
  assert.equal(step(plan, 'eslint'), undefined)
})

test("format follows format:check's globs: toolkit scripts yes, app scripts no", () => {
  const plan = planChecks(['packages/geo-toolkit/scripts/build.mjs', 'scripts/sync-bcdatamapper-data.mjs'], context)
  assert.deepEqual(step(plan, 'prettier').args.slice(2), ['packages/geo-toolkit/scripts/build.mjs'])
})

test('a test file is linted but does not run the core check alone', () => {
  const plan = planChecks(['src/lib/histogram.test.ts'], context)
  assert.ok(step(plan, 'eslint'))
  assert.match(skip(plan, 'typecheck:core').why, /no changed TypeScript source/)
  assert.ok(step(plan, 'vitest').args.includes('src/lib/histogram.test.ts'))
})

test('a core-check input runs it without any source change', () => {
  assert.ok(step(planChecks(['scripts/core-typecheck/files.txt'], context), 'typecheck:core'))
})

test('the road designer or the shared code it may use runs the boundary check', () => {
  assert.ok(step(planChecks(['src/lib/histogram.ts'], context), 'road-design:check-boundary'))
  assert.ok(step(planChecks(['scripts/road-design/manifest.mjs'], context), 'road-design:check-boundary'))
  assert.equal(step(planChecks(['src/maps/foodmap/Food.tsx'], context), 'road-design:check-boundary'), undefined)
})

test('a file read by path brings its test', () => {
  const plan = planChecks(['public/sw.js'], context)
  assert.ok(step(plan, 'vitest').args.includes('src/lib/serviceWorker.test.ts'))
  assert.equal(step(plan, 'eslint'), undefined)
  assert.ok(!step(planChecks([], context), 'vitest').args.includes('src/lib/serviceWorker.test.ts'))
})

test('the mobile tests run for apps/mobile and the designer modules it imports', () => {
  assert.ok(step(planChecks(['apps/mobile/src/App.tsx'], context), 'apps/mobile tests'))
  assert.ok(step(planChecks(['src/pages/dev-forestry-roads/fieldReview.ts'], context), 'apps/mobile tests'))
  assert.equal(step(planChecks(['src/pages/dev-forestry-roads/engine.ts'], context), 'apps/mobile tests'), undefined)
})

test('the mobile tests are named as not run when apps/mobile is not installed', () => {
  const plan = planChecks(['apps/mobile/src/App.tsx'], { ...context, mobileInstalled: false })
  assert.equal(step(plan, 'apps/mobile tests'), undefined)
  const left = skip(plan, 'apps/mobile tests')
  assert.equal(left.needed, true)
  assert.match(left.why, /no node_modules/)
})

test('a script with a node:test file beside it runs that file', () => {
  const plan = planChecks(['scripts/check-changed/plan.mjs'], context)
  assert.deepEqual(step(plan, 'node --test').args, ['--test', 'scripts/check-changed/plan.test.mjs'])
  assert.ok(skip(planChecks(['scripts/other.mjs'], context), 'node --test'))
})

test('duplicate paths are planned once', () => {
  const plan = planChecks(['src/lib/a.ts', 'src/lib/a.ts'], context)
  assert.deepEqual(plan.files, ['src/lib/a.ts'])
})

test('aliasImports resolves @/ imports to the files that exist', () => {
  const files = new Set(['src/pages/dev-forestry-roads/types.ts', 'src/lib/thing/index.ts'])
  const source = `import type { A } from '@/pages/dev-forestry-roads/types'\nexport { b } from '@/lib/thing'\nimport x from 'react'\nimport { y } from '@/missing'`
  assert.deepEqual(aliasImports(source, (file) => files.has(file)).sort(), [
    'src/lib/thing/index.ts',
    'src/pages/dev-forestry-roads/types.ts',
  ])
})

test("the lint plugin's tests are vitest's, never node --test's", () => {
  const files = ['scripts/eslint-plugin-pgmaps/index.mjs', 'scripts/eslint-plugin-pgmaps/rules.test.mjs']
  const plan = planChecks(files, {
    ...context,
    nodeTests: [...context.nodeTests, 'scripts/eslint-plugin-pgmaps/rules.test.mjs'],
  })
  assert.equal(step(plan, 'node --test'), undefined)
  for (const file of files) assert.ok(step(plan, 'vitest').args.includes(file), file)
})

test('checks every ski destination for data, generator, Field or ride changes', () => {
  for (const file of [
    'scripts/ski-hills/hills.json',
    'vendor/hart-ski-hill',
    'apps/mobile/src/ski/trails.ts',
    'src/pages/dev-ski-hills/data/extra.json',
  ]) {
    assert.ok(step(planChecks([file], context), 'vitest').args.includes('src/pages/dev-ski-hills/catalogue.test.ts'))
  }
})
