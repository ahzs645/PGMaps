import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PORTAL_CONNECTION_EVENT } from '@/lib/nechakoPortal'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { NechakoState, usePortalSessionState } from './web'

const fixtures = vi.hoisted(() => ({ status: vi.fn() }))
vi.mock('@/lib/nechakoPortal', async (original) => ({
  ...(await original<typeof import('@/lib/nechakoPortal')>()),
  getPortalConnectionStatus: fixtures.status,
  getPortalConnectionMode: () => 'gateway',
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
const tick = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}
const trees: ReactTestRenderer[] = []
beforeEach(() => {
  fixtures.status.mockReset()
  fixtures.status.mockResolvedValue({ canWrite: true, isAdmin: true })
  vi.stubGlobal('window', withWindowTimers(new EventTarget()))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  vi.unstubAllGlobals()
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
