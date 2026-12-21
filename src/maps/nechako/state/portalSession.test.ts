import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { portalConnectionAtom, portalSessionAtom, type PortalConnection } from './portalSession'

type Detail = { reason?: string; sourceReason?: string }

/** A connection whose status reads wait for `answer`, recording each read's signal. */
function fakeConnection() {
  const changes = new Set<(detail: Detail) => void>()
  const peeks = new Set<() => void>()
  const reads: {
    signal: AbortSignal
    answer: (status: { canWrite?: boolean; isAdmin?: boolean }) => void
    fail: () => void
  }[] = []
  const connection: PortalConnection = {
    status: (signal) =>
      new Promise((resolve, reject) => {
        reads.push({ signal, answer: resolve, fail: () => reject(Error('offline')) })
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
    throughGateway: () => true,
    onChange: (listener) => {
      changes.add(listener)
      return () => changes.delete(listener)
    },
    onPeek: (listener) => {
      peeks.add(listener)
      return () => peeks.delete(listener)
    },
  }
  return {
    connection,
    reads,
    change: (detail: Detail = {}) => changes.forEach((listener) => listener(detail)),
    peek: () => peeks.forEach((listener) => listener()),
    listening: () => changes.size + peeks.size,
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the portal session', () => {
  it('reads the status once for every reader, and stops listening when the last goes', async () => {
    const fake = fakeConnection()
    const registry = testRegistry({ initialValues: [[portalConnectionAtom, fake.connection]] })
    const first = registry.mount(portalSessionAtom)
    const second = registry.mount(portalSessionAtom)
    expect(fake.reads).toHaveLength(1)
    fake.reads[0].answer({ canWrite: true, isAdmin: true })
    await settle()
    expect(registry.get(portalSessionAtom)).toEqual({ canWrite: true, isAdmin: true, revision: 0 })
    first()
    second()
    await settle()
    expect(fake.listening()).toBe(0)
  })

  it('drops write and admin at once on a change, then reads again and bumps the revision', async () => {
    const fake = fakeConnection()
    const registry = testRegistry({ initialValues: [[portalConnectionAtom, fake.connection]] })
    const release = registry.mount(portalSessionAtom)
    fake.reads[0].answer({ canWrite: true, isAdmin: true })
    await settle()
    fake.change()
    expect(registry.get(portalSessionAtom)).toEqual({ canWrite: false, isAdmin: false, revision: 1 })
    expect(fake.reads).toHaveLength(2)
    fake.reads[1].answer({ canWrite: true })
    await settle()
    expect(registry.get(portalSessionAtom)).toEqual({ canWrite: true, isAdmin: false, revision: 2 })
    release()
  })

  it('reads nothing while the session changes hands, and aborts a read a change supersedes', async () => {
    const fake = fakeConnection()
    const registry = testRegistry({ initialValues: [[portalConnectionAtom, fake.connection]] })
    const release = registry.mount(portalSessionAtom)
    fake.change({ reason: 'session-changing' })
    expect(fake.reads[0].signal.aborted).toBe(true)
    expect(fake.reads).toHaveLength(1)
    // The first read's late answer is not taken.
    fake.reads[0].answer({ canWrite: true, isAdmin: true })
    await settle()
    expect(registry.get(portalSessionAtom)).toEqual({ canWrite: false, isAdmin: false, revision: 1 })
    release()
  })

  it('peeks without bumping the revision, and a failed read drops the capabilities', async () => {
    const fake = fakeConnection()
    const registry = testRegistry({ initialValues: [[portalConnectionAtom, fake.connection]] })
    const release = registry.mount(portalSessionAtom)
    fake.reads[0].answer({ canWrite: true, isAdmin: true })
    await settle()
    fake.peek()
    fake.reads[1].fail()
    await settle()
    expect(registry.get(portalSessionAtom)).toEqual({ canWrite: false, isAdmin: false, revision: 0 })
    release()
  })
})
