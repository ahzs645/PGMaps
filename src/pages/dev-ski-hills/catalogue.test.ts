import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { HILLS } from './hills'

it('keeps every ski package, trail map and Field planner in sync', () => {
  const run = (script: string, ...args: string[]) =>
    execFileSync(process.execPath, ['scripts/ski-hills/' + script + '.mjs', ...args], { encoding: 'utf8' })
  run('register', '--check')
  const report = JSON.parse(run('check'))
  expect(report.results.map((hill: { id: string }) => hill.id)).toEqual(HILLS.map((hill) => hill.id))
}, 90000)
