import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { CHECKS, PREPARE, WASM, stepsFor } from './steps.mjs'

const workflow = readFileSync(new URL('../../.github/workflows/checks.yml', import.meta.url), 'utf8')

/** The commands of a job: the lines of `- run: x` and `run: x` between its name and the next job's. */
function commandsOf(job) {
  const body = workflow.split(new RegExp(`^  ${job}:$`, 'm'))[1].split(/^ {2}[\w-]+:$/m)[0]
  return [...body.matchAll(/^\s+(?:- )?run: (.+)$/gm)].map((match) =>
    match[1].replace(/ --shard=\S+ ?\S* ?\S*\/3$/, ''),
  )
}

test('check:all runs every command of the types, lint and unit jobs', () => {
  const local = new Set([...PREPARE, ...CHECKS].map((step) => step.run))
  // The clean checkout installs by itself, and the release gates are only for a run started for them.
  const elsewhere = [/^npm ci /, /--ready$/, /^npm run legal:date$/, /--require-reviewed$/]
  const commands = ['types', 'lint', 'unit'].flatMap(commandsOf)
  assert.ok(commands.length > 12, `only ${commands.length} commands were read from checks.yml`)
  for (const command of commands)
    if (!elsewhere.some((pattern) => pattern.test(command)))
      assert.ok(local.has(command), `not in check:all: ${command}`)
})

test('the wasm files are rebuilt only when something they come from changed', () => {
  const names = (files) => stepsFor(files).map((step) => step.name)
  assert.deepEqual(
    names(['src/App.tsx']),
    CHECKS.map((step) => step.name),
  )
  assert.ok(names(['crates/cable-layout/src/lib.rs']).includes('cable layout wasm'))
  assert.ok(names(['crates/lidar-occlusion/src/grid.rs']).includes('LiDAR occlusion wasm'))
  assert.ok(names(['src/lib/heic/heic_decode.wasm']).includes(WASM[1].name))
  assert.ok(names(['scripts/lidar/laz-batch/src/lib.rs']).includes('LiDAR LAZ decoder wasm'))
  assert.ok(names(['src/lib/lidar/laz_batch.wasm']).includes('LiDAR LAZ decoder wasm'))
  assert.ok(names(['scripts/lidar/height-bench/walk.rs']).includes('LiDAR canopy heights wasm'))
  assert.ok(names(['src/lib/lidar/canopy_height.wasm']).includes('LiDAR canopy heights wasm'))
})

test('the checks start only by hand', () => {
  const triggers = workflow.split(/^on:$/m)[1].split(/^\w/m)[0]
  assert.doesNotMatch(triggers, /push|pull_request|schedule/)
})
