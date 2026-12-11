import { Atom, type AtomRegistry } from 'effect/reactivity'
import { afterEach, describe, expect, it } from 'vitest'

import { testRegistry, tick } from '@/lib/state/testing'
import type { FieldGreenUp } from '../greenUp'
import { createEmptyScene, createSampleScene, type ForestryScene } from '../scene'
import { sceneFingerprint } from '../sceneInput'
import {
  sceneAtom,
  sceneKeyAtom,
  sceneLoadAtom,
  sceneReadyAtom,
  sceneSaveAtom,
  sceneStoreAtom,
  sceneValueAtom,
  sceneWarningAtom,
  scenePersistenceAtom,
  type SceneStore,
} from './scene'

const named = (name: string): ForestryScene => {
  const scene = createEmptyScene()
  return { ...scene, viewpoint: { ...scene.viewpoint, name } }
}

/** The browser's two stores, faked: localStorage written at once, IndexedDB whose writes commit only when told. */
function fakeStores(start: {
  local?: { scene: ForestryScene; revision: number }
  idb?: { scene: unknown; revision: number }
}) {
  const stores = {
    local: start.local ?? null,
    idb: start.idb ?? null,
    pending: [] as Array<() => void>,
  }
  const store: SceneStore = {
    storedRevision: () => stores.local?.revision ?? 0,
    load: async () => stores.idb,
    keep: (scene, revision) => void (stores.local = { scene, revision }),
    save: (scene, revision) =>
      new Promise<void>((resolve) =>
        stores.pending.push(() => {
          stores.idb = { scene: JSON.parse(JSON.stringify(scene)), revision }
          resolve()
        }),
      ),
  }
  return { stores, store }
}

/** The page as it opens: the scene read from localStorage, the IndexedDB copy read, every edit written. */
function openPage(store: SceneStore, initial: ForestryScene) {
  const registry = testRegistry({
    initialValues: [
      [sceneStoreAtom, store],
      [sceneValueAtom, initial],
    ],
  })
  const unmount = [registry.mount(sceneLoadAtom), registry.mount(sceneSaveAtom)]
  return {
    registry,
    close: () => {
      unmount.forEach((stop) => stop())
      registry.dispose()
    },
  }
}

describe('the scene kept across a reload', () => {
  let close: () => void = () => {}
  afterEach(() => close())

  it('keeps an edit made just before a reload whose IndexedDB copy had not yet committed', async () => {
    const { stores, store } = fakeStores({})
    let page = openPage(store, named('first'))
    close = page.close
    await tick()
    expect(page.registry.get(sceneReadyAtom)).toBe(true)
    // The first copy reaches both stores.
    stores.pending.splice(0).forEach((commit) => commit())
    await tick()
    expect(page.registry.get(sceneAtom).viewpoint.name).toBe('first')
    // An edit: localStorage has it at once, IndexedDB's put is still queued when the page reloads.
    page.registry.set(sceneAtom, named('edited'))
    expect(stores.local?.scene.viewpoint.name).toBe('edited')
    await tick()
    expect(stores.pending.length).toBeGreaterThan(0)
    page.close()
    stores.pending = []

    page = openPage(store, stores.local!.scene)
    close = page.close
    await tick()
    expect(page.registry.get(sceneAtom).viewpoint.name).toBe('edited')
  })

  it('still takes the IndexedDB copy when it is the newer one, as a scene too large for localStorage is', async () => {
    const { store } = fakeStores({
      local: { scene: named('older'), revision: 3 },
      idb: { scene: named('newer'), revision: 4 },
    })
    const page = openPage(store, named('older'))
    close = page.close
    await tick()
    expect(page.registry.get(sceneAtom).viewpoint.name).toBe('newer')
    expect(page.registry.get(scenePersistenceAtom).loaded).toBe(4)
  })

  it('takes the IndexedDB copy kept before revisions were stored', async () => {
    const { store } = fakeStores({
      local: { scene: named('local'), revision: 0 },
      idb: { scene: named('stored'), revision: 0 },
    })
    const page = openPage(store, named('local'))
    close = page.close
    await tick()
    expect(page.registry.get(sceneAtom).viewpoint.name).toBe('stored')
  })

  it('never takes the IndexedDB copy over an edit made while it was read', async () => {
    const { store } = fakeStores({ idb: { scene: named('stored'), revision: 9 } })
    const page = openPage(store, named('local'))
    close = page.close
    page.registry.set(sceneAtom, named('edited'))
    await tick()
    expect(page.registry.get(sceneAtom).viewpoint.name).toBe('edited')
  })

  it('writes only while the page mounts the save, never because something reads the scene', async () => {
    const { stores, store } = fakeStores({})
    const registry = testRegistry({
      initialValues: [
        [sceneStoreAtom, store],
        [sceneValueAtom, named('first')],
        [sceneReadyAtom, true],
      ],
    })
    close = () => registry.dispose()
    registry.set(sceneAtom, named('edited'))
    expect(registry.get(sceneAtom).viewpoint.name).toBe('edited')
    await tick()
    expect(stores.local).toBeNull()
    const unmount = registry.mount(sceneSaveAtom)
    expect(stores.local?.scene.viewpoint.name).toBe('edited')
    unmount()
    registry.set(sceneAtom, named('after'))
    await tick()
    expect(stores.local?.scene.viewpoint.name).toBe('edited')
  })

  it('writes nothing before the IndexedDB copy is read, and reports a store that fails', async () => {
    const { stores, store } = fakeStores({})
    const failing: SceneStore = { ...store, load: () => Promise.reject(Error('shut')) }
    const page = openPage(failing, named('first'))
    close = page.close
    expect(stores.local).toBeNull()
    await tick()
    expect(page.registry.get(sceneWarningAtom)).toMatch(/Stored scene could not be loaded/)
    expect(page.registry.get(sceneReadyAtom)).toBe(true)
    expect(stores.local?.scene.viewpoint.name).toBe('first')
  })
})

const square: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.7, 53.9],
      [-122.69, 53.9],
      [-122.69, 53.91],
      [-122.7, 53.9],
    ],
  ],
}

/** The sample with a harvested opening, which carries no field check yet. */
function withOpening(scene: ForestryScene): ForestryScene {
  const harvested = {
    id: 'h',
    name: 'Old opening',
    role: 'harvested',
    geometry: square,
  } as ForestryScene['targets'][number]
  return { ...scene, targets: [...scene.targets, harvested] }
}

/** The opening's field green-up check, entered. */
const withGreenUp = (scene: ForestryScene, fieldGreenUp: FieldGreenUp): ForestryScene => ({
  ...scene,
  targets: scene.targets.map((target) => (target.id === 'h' ? { ...target, fieldGreenUp } : target)),
})

describe('what stales the run', () => {
  let registry: AtomRegistry.AtomRegistry
  afterEach(() => registry.dispose())

  /** How many times something keyed to the run's key would have started. */
  function keyed(initial: ForestryScene) {
    registry = testRegistry({ initialValues: [[sceneValueAtom, initial]] })
    let runs = 0
    const counter = Atom.make((get) => {
      get(sceneKeyAtom)
      return ++runs
    })
    registry.mount(counter)
    registry.get(counter)
    return () => {
      registry.get(counter)
      return runs
    }
  }

  const edits: Array<[string, (scene: ForestryScene) => ForestryScene, boolean]> = [
    ['a review record', (s) => ({ ...s, viaReview: { ...s.viaReview, visualsNote: 'Seen from the road.' } }), false],
    [
      'report metadata',
      (s) => ({ ...s, reportMetadata: { ...s.reportMetadata, licensee: 'A' } as ForestryScene['reportMetadata'] }),
      false,
    ],
    [
      'a tree-free area',
      (s) => ({
        ...s,
        treeFreeAreas: [
          ...(s.treeFreeAreas ?? []),
          {
            id: 'a',
            name: 'A',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 0],
                ],
              ],
            },
          } as never,
        ],
      }),
      false,
    ],
    [
      'a view of interest',
      (s) => ({
        ...s,
        viewsOfInterest: [
          ...(s.viewsOfInterest ?? []),
          { id: 'v', name: 'V', coordinates: [-122.7, 53.9], bearing: 0 } as never,
        ],
      }),
      false,
    ],
    [
      'a wildlife tree patch',
      (s) => ({
        ...s,
        masks: [...(s.masks ?? []), { id: 'm', name: 'WTP', kind: 'retained', source: 'drawn', geometry: square }],
      }),
      true,
    ],
    [
      'a draft green-up check',
      (s) => withGreenUp(s, { finding: 'yes', greenedUpPercent: 100, observedOn: '', observedBy: '' }),
      false,
    ],
    [
      'a complete green-up check',
      (s) => withGreenUp(s, { finding: 'yes', greenedUpPercent: 100, observedOn: '2026-06-01', observedBy: 'AJ' }),
      true,
    ],
    [
      'adopting a view’s landform',
      (s) => ({
        ...s,
        targets: [
          ...s.targets,
          {
            id: 'lf-view',
            name: 'View landform',
            role: 'landscape',
            geometry: square,
          } as ForestryScene['targets'][number],
        ],
      }),
      true,
    ],
    [
      'the observer height',
      (s) => ({ ...s, settings: { ...s.settings, observerHeightMeters: s.settings.observerHeightMeters + 1 } }),
      true,
    ],
  ]

  for (const [what, edit, stales] of edits) {
    it(`${stales ? 'stales' : 'never stales'} the run: ${what}`, () => {
      const scene = withOpening(createSampleScene())
      const runs = keyed(scene)
      const before = runs()
      const next = edit(scene)
      expect(sceneFingerprint(next) !== sceneFingerprint(scene)).toBe(stales)
      registry.set(sceneAtom, next)
      expect(runs()).toBe(stales ? before + 1 : before)
    })
  }
})
