import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { MANY_FILES, WIDE, mergeSteps, wideReason } from './scope.mjs'
import { CHECKS } from './steps.mjs'

const names = (files) => mergeSteps(files, 'abc123').steps.map(({ name }) => name)
const all = CHECKS.map(({ name }) => name)

test('a change to one page gets the whole type check and the check of what it changed', () => {
  const { wide, steps, leftOut } = mergeSteps(['src/pages/dev-lidar/LidarMap.tsx', 'docs/lidar-viewer.md'], 'abc123')
  assert.equal(wide, null)
  assert.equal(steps[0].run, 'node scripts/check-changed.mjs --base abc123')
  const run = steps.map(({ name }) => name)
  assert.ok(run.includes('types'))
  for (const name of ['lint', 'unit tests', 'app build', 'legal rules']) assert.ok(!run.includes(name), name)
  // Every step of the full check is either run or named as left out.
  assert.deepEqual([...run.slice(1), ...leftOut].sort(), [...all].sort())
})

test('a change to what every page uses gets the full check', () => {
  for (const file of [
    'package-lock.json',
    'vite.config.ts',
    'vendor/graph-kit',
    'packages/geo-toolkit',
    'src/components/ui/button.tsx',
    'src/index.css',
    'scripts/eslint-plugin-pgmaps/index.mjs',
  ]) {
    assert.ok(wideReason(['src/pages/dev-lidar/LidarMap.tsx', file])?.startsWith(file), file)
    assert.deepEqual(names([file]), all)
  }
  assert.equal(wideReason(['package.json', 'src/index.css.ts', 'scripts/check-all.mjs']), null)
})

test('so does a change to very many files', () => {
  const files = (count) => Array.from({ length: count }, (_, index) => `src/pages/dev-lidar/file${index}.ts`)
  assert.equal(wideReason(files(MANY_FILES)), null)
  assert.match(wideReason(files(MANY_FILES + 1)), /more than/)
})

test('the slower checks run when what they read changed', () => {
  assert.ok(names(['scripts/legal-rules/build-packs.mjs']).includes('legal rules'))
  assert.ok(names(['crates/cable-layout/src/lib.rs']).includes('cable layout wasm'))
})

test('every path that asks for the full check exists', () => {
  for (const { match } of WIDE)
    for (const path of match) assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), path)
})
