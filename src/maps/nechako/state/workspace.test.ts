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
const BASE = '/data/nechako-showcase/'
/** A portal project as the anonymous default load returns it: its camera, and Google imagery checked. */
const defaultProject = {
  success: true,
  status: 'success',
  loggedIn: false,
  attributes: {
    coordinates: [-123.9985, 53.9425],
    scale: 750000,
    projectId: '30',
    layers: [
      {
        isBase: true,
        checked: false,
        name: 'OpenStreetMap',
        sourceType: 'XYZ',
        urls: ['http://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],
      },
      {
        isBase: true,
        checked: true,
        name: 'Google Imagery',
        sourceType: 'XYZ',
        urls: ['http://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'],
      },
    ],
  },
}
const withDefault = { projects: [{ id: 30, file: 'public-projects/project-30.json', default: true }] }

/** Readers whose answers wait for the test, recording each read's path and signal. */
function pendingReads(catalogue: unknown = withDefault) {
  const answers: Record<string, unknown> = {
    [`${BASE}public-projects/index.json`]: catalogue,
    [`${BASE}public-projects/project-30.json`]: defaultProject,
    [`${BASE}research-workspace.json`]: saved,
  }
  const asked: { path: string; signal: AbortSignal; answer: () => void; fail: (reason: unknown) => void }[] = []
  const reads: NechakoReads = {
    showcaseBase: BASE,
    capabilities: () => Promise.reject(Error('no capabilities in this test')),
    json: (path, signal) =>
      new Promise((resolve, reject) => {
        asked.push({ path, signal, answer: () => resolve(answers[path]), fail: reject })
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
    boundary: async () => ({ vector: outline, bounds }),
  }
  return { reads, asked }
}

function registryWith(reads: NechakoReads) {
  return testRegistry({ initialValues: [[nechakoReadsAtom, reads]] })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the native portal first read', () => {
  it('opens the default project at its camera and on its basemap, with the research locations hidden and the outline', async () => {
    const { reads, asked } = pendingReads()
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    expect(asked.map((ask) => ask.path)).toEqual([
      `${BASE}public-projects/index.json`,
      `${BASE}research-workspace.json`,
    ])
    for (const ask of asked.slice()) ask.answer()
    await vi.waitFor(() => expect(asked.map((ask) => ask.path)).toContain(`${BASE}public-projects/project-30.json`))
    asked[2].answer()
    expect(AsyncResult.isSuccess(await settled(registry, portalStartAtom))).toBe(true)
    const workspace = registry.get(workspaceAtom)
    expect(workspace.camera.center).toEqual([-123.9985, 53.9425])
    expect(workspace.basemap).toBe('satellite')
    expect(workspace.vectors.map((vector) => [vector.id, vector.visible])).toEqual([
      ['nechako-research-locations', false],
      ['nechako-outline', true],
    ])
    // The project's camera opens the map, not the outline's bounds.
    expect(registry.get(initialBoundsAtom)).toBeUndefined()
    release()
  })

  it('opens the research workspace on the outline when no project is the default', async () => {
    const { reads, asked } = pendingReads({ projects: [{ id: 4, file: 'public-projects/project-4.json' }] })
    const registry = registryWith(reads)
    const release = registry.mount(portalStartAtom)
    registry.set(portalStartAtom, undefined)
    for (const ask of asked.slice()) ask.answer()
    expect(AsyncResult.isSuccess(await settled(registry, portalStartAtom))).toBe(true)
    expect(asked).toHaveLength(2)
    const workspace = registry.get(workspaceAtom)
    expect(workspace.basemap).toBeUndefined()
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
    // Each run reads the project catalogue and the research workspace together.
    expect(asked).toHaveLength(4)
    expect(asked.slice(0, 2).every((ask) => ask.signal.aborted)).toBe(true)
    expect(asked.slice(2).some((ask) => ask.signal.aborted)).toBe(false)
    asked[3].fail(Error('Failed to fetch research-workspace.json: 404'))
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
