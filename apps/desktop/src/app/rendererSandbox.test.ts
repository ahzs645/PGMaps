import test from 'node:test'
import assert from 'node:assert/strict'
import { rendererSandbox, seccompMode } from './rendererSandbox.ts'

const status = (mode: number) => `Name:\tpgmaps\nNoNewPrivs:\t1\nSeccomp:\t${mode}\nSeccomp_filters:\t3\n`

test('reads the seccomp mode, not Seccomp_filters', () => {
  assert.equal(seccompMode(status(2)), 2)
  assert.equal(seccompMode(status(0)), 0)
  assert.equal(seccompMode('Name:\tx\n'), null)
})

test('a renderer with a seccomp filter on Linux is sandboxed', async () => {
  const report = await rendererSandbox({
    pid: 42,
    platform: 'linux',
    noSandboxSwitch: false,
    metrics: () => [],
    readStatus: async () => status(2),
  })
  assert.deepEqual(report, { sandboxed: true, evidence: 'renderer has a seccomp-bpf filter' })
})

test('--no-sandbox or no filter is not sandboxed, whatever the window preferences', async () => {
  const base = { pid: 42, platform: 'linux' as const, metrics: () => [], readStatus: async () => status(0) }
  assert.equal((await rendererSandbox({ ...base, noSandboxSwitch: true })).sandboxed, false)
  assert.equal((await rendererSandbox({ ...base, noSandboxSwitch: false })).sandboxed, false)
  const unreadable = await rendererSandbox({
    ...base,
    noSandboxSwitch: false,
    readStatus: async () => {
      throw Error('gone')
    },
  })
  assert.equal(unreadable.sandboxed, false)
})

test('macOS and Windows use the process metrics', async () => {
  const metrics = () => [
    { pid: 7, sandboxed: false },
    { pid: 42, sandboxed: true },
  ]
  assert.equal(
    (await rendererSandbox({ pid: 42, platform: 'darwin', noSandboxSwitch: false, metrics })).sandboxed,
    true,
  )
  assert.equal((await rendererSandbox({ pid: 7, platform: 'win32', noSandboxSwitch: false, metrics })).sandboxed, false)
  assert.equal((await rendererSandbox({ pid: 9, platform: 'win32', noSandboxSwitch: false, metrics })).sandboxed, false)
})
