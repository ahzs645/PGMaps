import { Atom, AsyncResult } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { EMPTY_WORKSPACE, type VectorData } from '../data/workspace'
import { portalConnectionAtom, type PortalConnection } from './portalSession'
import {
  initialBoundsAtom,
  nechakoReadsAtom,
  PORTAL_START_TIMEOUT_MS,
  portalStartAtom,
  researchWorkspacePathAtom,
  SESSION_CHANGED_WARNING,
  workspaceAtom,
  workspaceGuardAtom,
  type NechakoReads,
} from './workspace'

const outline: VectorData = {
  id: 'nechako-outline',
  name: 'Nechako',
  visible: true,
  color: '#000000',
  data: { type: 'FeatureCollection', features: [] },
}
const saved = {
  ...EMPTY_WORKSPACE,
  vectors: [{ ...outline, id: 'nechako-research-locations', name: 'Research locations' }],
}
const bounds: [number, number, number, number] = [-127, 53, -123, 55]

/** Readers whose answers wait for the test, recording each read's path and signal. */
function pendingReads() {
  const asked: { path: string; signal: AbortSignal; answer: () => void; fail: (reason: unknown) => void }[] = []
  const reads: NechakoReads = {
    json: (path, signal) =>
      new Promise((resolve, reject) => {
        asked.push({ path, signal, answer: () => resolve(saved), fail: reject })
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
    boundary: async () => ({ vector: outline, bounds }),
  }
  return { reads, asked }
}

function registryWith(reads: NechakoReads) {
  return testRegistry({
    initialValues: [
      [nechakoReadsAtom, reads],
      [researchWorkspacePathAtom, '/data/nechako-showcase/research-workspace.json'],
    ],
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the native portal first read', () => {
  it('opens the workspace with the research locations hidden, the outline added and its bounds kept', async () => {
    const { reads, asked } = pendingReads()
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    expect(asked.map((ask) => ask.path)).toEqual(['/data/nechako-showcase/research-workspace.json'])
    asked[0].answer()
    expect(AsyncResult.isSuccess(await settled(registry, portalStartAtom))).toBe(true)
    const workspace = registry.get(workspaceAtom)
    expect(workspace.vectors.map((vector) => [vector.id, vector.visible])).toEqual([
      ['nechako-research-locations', false],
      ['nechako-outline', true],
    ])
    expect(registry.get(initialBoundsAtom)).toEqual(bounds)
    release()
  })

  it('aborts a read a retry supersedes, and never takes its answer', async () => {
    const { reads, asked } = pendingReads()
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    registry.set(portalStartAtom, undefined)
    expect(asked).toHaveLength(2)
    expect(asked[0].signal.aborted).toBe(true)
    expect(asked[1].signal.aborted).toBe(false)
    asked[1].fail(Error('Failed to fetch research-workspace.json: 404'))
    const result = await settled(registry, portalStartAtom)
    expect(AsyncResult.isFailure(result)).toBe(true)
    if (AsyncResult.isFailure(result)) {
      const failure = AsyncResult.error(result)
      expect(failure._tag === 'Some' && failure.value.message).toBe('Failed to fetch research-workspace.json: 404')
    }
    expect(registry.get(workspaceAtom)).toBe(EMPTY_WORKSPACE)
    release()
  })

  it('aborts the read when the page leaves (the run reset)', () => {
    const { reads, asked } = pendingReads()
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    registry.set(portalStartAtom, Atom.Reset)
    expect(asked[0].signal.aborted).toBe(true)
    release()
  })

  it('gives up after the time limit with the message the page printed', async () => {
    vi.useFakeTimers()
    const { reads, asked } = pendingReads()
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    await vi.advanceTimersByTimeAsync(PORTAL_START_TIMEOUT_MS + 1)
    expect(asked[0].signal.aborted).toBe(true)
    const result = registry.get(portalStartAtom)
    expect(AsyncResult.isFailure(result)).toBe(true)
    if (AsyncResult.isFailure(result)) {
      const failure = AsyncResult.error(result)
      expect(failure._tag === 'Some' && failure.value.message).toBe(
        'The bundled map data took too long to load. Retry to open the preview.',
      )
    }
    release()
  })
})

describe('the workspace guard', () => {
  it('clears session-bound data on a connection change while held, keeping the camera', () => {
    const listeners = new Set<() => void>()
    const connection: PortalConnection = {
      status: () => new Promise(() => {}),
      throughGateway: () => false,
      onChange: (listener) => {
        const changed = () => listener({})
        listeners.add(changed)
        return () => listeners.delete(changed)
      },
      onPeek: () => () => {},
    }
    const registry = testRegistry({ initialValues: [[portalConnectionAtom, connection]] })
    const camera = { ...EMPTY_WORKSPACE.camera, zoom: 9 }
    registry.set(workspaceAtom, { ...EMPTY_WORKSPACE, camera, sessionBound: true, vectors: [outline] })
    const release = registry.mount(workspaceGuardAtom)
    listeners.forEach((change) => change())
    expect(registry.get(workspaceAtom)).toEqual({ ...EMPTY_WORKSPACE, camera, warnings: [SESSION_CHANGED_WARNING] })
    release()
  })
})
