import { existsSync, readFileSync } from 'node:fs'
import { AsyncResult, Atom } from 'effect/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { addFeature, editBuilding, editFeature } from '../planDraft'
import { formatPlan, readCampusPlan } from '../planLayers'
import { planMaps } from '../planMaps'
import { planAtom, planOpenAtom, planPreviewAtom, savePlanAtom, type PlanEditing } from './plan'
import { campusPlanAtom, floorPlansAtom } from './plans'
import { createWalking } from '../walking'

// The rooms are drawn from files that are not in the project.
vi.mock('./web', async (real) => ({
  ...(await real<typeof import('./web')>()),
  campusAtom: Atom.make(() => {
    const data = (name: string) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
    const network = createWalking(data('trails.json'), data('campus-paths.json'), data('approaches.json'))
    return AsyncResult.success({ network })
  }),
}))

const D = new URL('../', import.meta.url)
const text = readFileSync(new URL('campus-plan.json', D), 'utf8')
const file = readCampusPlan(JSON.parse(text))
/** The page's own data files, wherever the bundler says they are. */
const at = (url: string) => {
  const name = decodeURIComponent(url.split('?')[0].split('/').at(-1)!)
  const here = [new URL(name, D), new URL('fonts/' + name, D)].find((path) => existsSync(path))
  if (!here) throw Error('No ' + url)
  return here
}
function open(changed = text, more: Parameters<typeof testRegistry>[0] = {}) {
  const read = (url: string) => (url.includes('campus-plan') ? Buffer.from(changed) : readFileSync(at(url)))
  const reads: string[] = []
  const registry = testRegistry({
    dataFiles: {
      url: (path: string) => path,
      bytes: async (url: string) => (reads.push(url), new Uint8Array(read(url))),
      json: async <T>(url: string) => (reads.push(url), JSON.parse(read(url).toString()) as T),
    },
    ...more,
  })
  registry.mount(planAtom)
  return { registry, reads, now: () => AsyncResult.getOrThrow(registry.get(planAtom)) as PlanEditing }
}

let kept: Map<string, string>
beforeEach(() => {
  kept = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())
const [first] = file.features

describe('the campus plan’s draft', () => {
  it('is kept for the next visit, as its changes alone', async () => {
    const { registry, now } = open()
    await settledValue(registry, planAtom)
    expect(registry.get(planOpenAtom)).toBe(false)
    registry.set(planAtom, { edit: (plan) => editFeature(plan, first.id, { name: 'Kept' }) })
    registry.set(planAtom, { edit: (plan) => editBuilding(plan, '05', { use: 'operations' }) })
    expect([...kept.values()][0].length).toBeLessThan(5000)

    const later = open()
    expect(later.registry.get(planOpenAtom)).toBe(true)
    await settledValue(later.registry, planAtom)
    expect(formatPlan(later.now().plan)).toBe(formatPlan(now().plan))
    const { changes } = await settledValue(later.registry, planPreviewAtom)
    expect([changes.features.length, changes.buildings.length]).toEqual([1, 1])
  })
  it('leaves nothing behind once all of it is undone', async () => {
    const { registry, now } = open()
    await settledValue(registry, planAtom)
    registry.set(planAtom, { edit: (plan) => editFeature(plan, first.id, { name: 'Gone' }) })
    registry.set(planAtom, 'undo')
    expect(now().plan).toEqual(file)
    expect(kept.size).toBe(0)
    registry.set(planAtom, 'redo')
    expect(now().plan.features[0].name).toBe('Gone')
  })
  it('goes on top of a newer file, and asks to check what changed in both', async () => {
    const { registry } = open()
    await settledValue(registry, planAtom)
    registry.set(planAtom, { edit: (plan) => editFeature(plan, first.id, { name: 'Mine' }) })
    const later = open(formatPlan(editFeature(file, first.id, { name: 'Theirs' })))
    await settledValue(later.registry, planAtom)
    expect(later.now()).toMatchObject({ both: [first.id] })
    expect(later.now().plan.features[0].name).toBe('Mine')
    later.registry.set(planAtom, 'accept')
    expect(later.now().both).toBeUndefined()
  })
  it('starts afresh when what was kept cannot be read', async () => {
    kept.set('pgmaps-indoor-plan', '{"features":[{"id":"a","now":{"id":"a"}}],"buildings":[]}')
    const { registry, now } = open()
    await settledValue(registry, planAtom)
    expect(now().plan).toEqual(file)
  })
  it('is saved to the project with the version it was made to', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"hash":"next"}'))
    const { registry, now } = open(text, { fetch })
    const { hash } = await settledValue(registry, planAtom)
    registry.set(planAtom, { edit: (plan) => editFeature(plan, first.id, { name: 'Saved' }) })
    registry.mount(savePlanAtom)
    registry.set(savePlanAtom, { hash, plan: now().plan })
    await vi.waitFor(() => expect(now().hash).toBe('next'))
    const sent = JSON.parse(fetch.mock.calls[0][1]!.body as string)
    expect(sent.hash).toBe(hash)
    expect(readCampusPlan(sent.plan).features[0].name).toBe('Saved')
    const { changes } = await settledValue(registry, planPreviewAtom)
    expect(changes.features).toEqual([])
    expect(now().history.past).toHaveLength(1)
  })
})

describe('the export of maps', () => {
  it('draws the changes that are not saved', async () => {
    const { registry } = open()
    await settledValue(registry, planAtom)
    const use = planMaps.find(({ id }) => id === 'concept')!
    const colour = use.layers[0].look.colour
    const added = addFeature(
      file,
      { kind: use.layers[0].kinds[0], status: use.layers[0].status ?? 'proposed', sort: use.layers[0].sort },
      {
        area: [
          [
            [-122.815, 53.892],
            [-122.814, 53.892],
            [-122.814, 53.893],
            [-122.815, 53.892],
          ],
        ],
      },
    )
    registry.mount(floorPlansAtom)
    const draw = async () => {
      registry.set(floorPlansAtom, {
        storeys: [],
        site: false,
        maps: [use.id],
        paper: 'letter',
        format: 'svg',
        date: 'June 1, 2027',
      })
      const { blob } = await settledValue(registry, floorPlansAtom)
      return blob.text()
    }
    const before = await draw()
    expect(before.toLowerCase()).toContain(colour.toLowerCase())
    registry.set(planAtom, { edit: () => added.plan })
    expect(await settledValue(registry, campusPlanAtom)).toEqual(added.plan)
    expect((await draw()).length).toBeGreaterThan(before.length)
  })
})
