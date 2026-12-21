import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PORTAL_CONNECTION_EVENT } from '@/lib/nechakoPortal'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { NechakoState, usePortalSessionState, usePortalStatus } from './web'

const fixtures = vi.hoisted(() => ({ status: vi.fn(), mode: vi.fn(() => 'gateway') }))
vi.mock('@/lib/nechakoPortal', async (original) => ({
  ...(await original<typeof import('@/lib/nechakoPortal')>()),
  getPortalConnectionStatus: fixtures.status,
  getPortalConnectionMode: fixtures.mode,
}))
vi.mock('@/lib/nechakoConnection', async (original) => ({
  ...(await original<typeof import('@/lib/nechakoConnection')>()),
  isHostedPortalGateway: () => false,
}))

const shown: Record<string, { canWrite: boolean; isAdmin: boolean }> = {}
function Reader({ name }: { name: string }) {
  const session = usePortalSessionState()
  useLayoutEffect(() => {
    shown[name] = { canWrite: session.canWrite, isAdmin: session.isAdmin }
  })
  return null
}
const statuses: Record<string, ReturnType<typeof usePortalStatus>> = {}
function StatusReader({ name }: { name: string }) {
  const status = usePortalStatus()
  useLayoutEffect(() => {
    statuses[name] = status
  })
  return null
}
const tick = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}
const trees: ReactTestRenderer[] = []
beforeEach(() => {
  fixtures.mode.mockReturnValue('gateway')
  fixtures.status.mockReset()
  fixtures.status.mockResolvedValue({ canWrite: true, isAdmin: true })
  vi.stubGlobal('window', withWindowTimers(new EventTarget()))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  vi.unstubAllGlobals()
})

it('leaves the optional gateway alone on public visits until Check connection', async () => {
  fixtures.mode.mockReturnValue('direct')
  fixtures.status.mockResolvedValue({ available: true, loggedIn: false })
  await act(async () => {
    trees.push(
      create(
        <NechakoState>
          <StatusReader name="public" />
        </NechakoState>,
      ),
    )
    await tick()
  })
  expect(fixtures.status).not.toHaveBeenCalled()
  expect(statuses.public.status?.available).toBe(false)
  await act(async () => {
    await statuses.public.check()
  })
  expect(fixtures.status).toHaveBeenCalledTimes(1)
  expect(statuses.public.status?.available).toBe(true)
})

it('reads the status again for a panel joining a session another holds, in its own registry only', async () => {
  let first: ReactTestRenderer | undefined
  let other: ReactTestRenderer | undefined
  await act(async () => {
    first = create(
      <NechakoState>
        <Reader name="a" />
      </NechakoState>,
    )
    other = create(
      <NechakoState>
        <Reader name="other" />
      </NechakoState>,
    )
    await tick()
  })
  trees.push(first!, other!)
  expect(fixtures.status).toHaveBeenCalledTimes(2)
  expect(shown.a).toEqual({ canWrite: true, isAdmin: true })
  fixtures.status.mockResolvedValue({ canWrite: false, isAdmin: false })
  await act(async () => {
    first!.update(
      <NechakoState>
        <Reader name="a" />
        <Reader name="b" />
      </NechakoState>,
    )
    await tick()
  })
  // One peek for the joining panel, and none for the other route's registry.
  expect(fixtures.status).toHaveBeenCalledTimes(3)
  expect(shown.a).toEqual({ canWrite: false, isAdmin: false })
  expect(shown.b).toEqual({ canWrite: false, isAdmin: false })
  expect(shown.other).toEqual({ canWrite: true, isAdmin: true })
})

it('drops write and admin in the change event itself, before the gateway answers', async () => {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <NechakoState>
        <Reader name="a" />
      </NechakoState>,
    )
    await tick()
  })
  trees.push(tree!)
  expect(shown.a).toEqual({ canWrite: true, isAdmin: true })
  fixtures.status.mockReturnValue(new Promise(() => {}))
  act(() => {
    window.dispatchEvent(new Event(PORTAL_CONNECTION_EVENT))
  })
  expect(shown.a).toEqual({ canWrite: false, isAdmin: false })
})

it('shows a joining panel no answer asked before it mounted, and its own once it comes', async () => {
  fixtures.status.mockResolvedValue({ available: true, loggedIn: true, canWrite: true })
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <NechakoState>
        <StatusReader name="a" />
      </NechakoState>,
    )
    await tick()
  })
  trees.push(tree!)
  expect(statuses.a.status).toEqual({ available: true, loggedIn: true, canWrite: true })
  let answer: (value: unknown) => void = () => {}
  fixtures.status.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  await act(async () => {
    tree!.update(
      <NechakoState>
        <StatusReader name="a" />
        <StatusReader name="b" />
      </NechakoState>,
    )
    await tick()
  })
  // The first panel keeps the answer it had; the new one waits for the read its mount asked.
  expect(statuses.a.status?.loggedIn).toBe(true)
  expect(statuses.b.status).toBeUndefined()
  await act(async () => {
    answer({ available: true, loggedIn: false })
    await tick()
  })
  expect(statuses.a.status).toEqual({ available: true, loggedIn: false })
  expect(statuses.b.status).toEqual({ available: true, loggedIn: false })
})

it('keeps whether the gateway is there through a change, signed out, and Check reports its failure', async () => {
  fixtures.status.mockResolvedValue({ available: true, loggedIn: true, canWrite: true, isAdmin: true })
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <NechakoState>
        <StatusReader name="a" />
      </NechakoState>,
    )
    await tick()
  })
  trees.push(tree!)
  fixtures.status.mockReturnValue(new Promise(() => {}))
  act(() => {
    window.dispatchEvent(new Event(PORTAL_CONNECTION_EVENT))
  })
  expect(statuses.a.status).toEqual({ available: true, loggedIn: false, canWrite: false, isAdmin: false })
  const failure = new Error('gateway down')
  fixtures.status.mockRejectedValue(failure)
  let checked: unknown
  await act(async () => {
    checked = await statuses.a.check()
  })
  expect(checked).toBe(failure)
  expect(statuses.a.status).toBeUndefined()
  expect(statuses.a.failure).toBe(failure)
})
