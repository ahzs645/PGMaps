import { createRef, type ComponentProps } from 'react'
import { RegistryContext } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import type { AtomRegistry } from 'effect/reactivity'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { SelectField } from '@/components/ui/form-field'
import type { MapRef } from '@/components/ui/map'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { readGeoFile, type ImportedCollection } from '@/lib/geoFileImport'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { memoryStore } from '@/lib/state/memoryStore'
import { StoreFailure } from '@/lib/state/services'
import { testRegistry, tick } from '@/lib/state/testing'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { ProjectFiles } from './Files'
import { presetProfile } from './street/profile'
import { createStudy } from './study'
import { OLDER_SAVES_KEY as KEY, type StudioProject } from './project'

vi.mock('@/lib/geoFileImport', () => ({ readGeoFile: vi.fn() }))
vi.mock('@/lib/offline/persistentStorage', () => ({ keepStoragePersistent: vi.fn() }))
const site = siteRectangle([12, 49], 80, 50)
const project: StudioProject = {
  name: 'Before',
  colorMode: 'height',
  format: 'urban-studio-v1',
  street: presetProfile(),
  scenario: { site, baseline: [], proposed: [], floorHeightM: 3, corridor: null },
}

let renderer: ReactTestRenderer
let registry: AtomRegistry.AtomRegistry
const files = (props: ComponentProps<typeof ProjectFiles>) => (
  <RegistryContext.Provider value={registry}>
    <ProjectFiles {...props} />
  </RegistryContext.Provider>
)
beforeEach(() => {
  registry = testRegistry()
})
afterEach(() => {
  act(() => renderer.unmount())
  registry.dispose()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function options() {
  return {
    project,
    mapRef: createRef<MapRef>(),
    study: createStudy(project.scenario),
    baseline: false,
    suspended: false,
    view: 'plan' as const,
    onName: vi.fn(),
    onLoad: vi.fn(),
    onSaved: vi.fn(),
    onInventory: vi.fn(),
  }
}

function choose(index: number, file: unknown) {
  const input = renderer.root.findAllByType('input').filter((input) => input.props.type === 'file')[index]
  const target = { files: [file], value: 'chosen-file' }
  act(() => input.props.onChange({ target }))
  expect(target.value).toBe('')
}

const button = (label: string) => renderer.root.findAllByType('button').find((node) => node.children.includes(label))!

/** What an earlier version of the studio left in localStorage. */
function older(projects?: unknown[]) {
  const storage = new Map<string, string>(projects ? [[KEY, JSON.stringify(projects)]] : [])
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  }
  vi.stubGlobal('window', withWindowTimers({ localStorage }))
  return storage
}
const settled = () => act(async () => void (await tick(30)))
async function open(props: ComponentProps<typeof ProjectFiles>, store = memoryStore()) {
  registry.dispose()
  registry = testRegistry({ store })
  act(() => {
    renderer = create(files(props))
  })
  act(() => renderer.root.findAllByType('button')[0].props.onClick())
  await settled()
}
async function press(label: string) {
  act(() => button(label).props.onClick())
  await settled()
}
const saves = () =>
  optionsFromChildren(
    renderer.root.findAllByType(SelectField).find((item) => item.props.label === 'Saved on this browser')?.props
      .children,
  ).map(({ value }) => value)

describe('Studio file operations', () => {
  it('asks for persistent storage only after the project is saved successfully', async () => {
    older()
    const props = options()
    const memory = memoryStore()
    let full = true
    const store: typeof memory = {
      ...memory,
      open: (place) => {
        const kept = memory.open(place)
        const refuse = Effect.fail(new StoreFailure({ message: 'Keeping a record: QuotaExceededError' }))
        return { ...kept, set: (key, value) => Effect.suspend(() => (full ? refuse : kept.set(key, value))) }
      },
    }
    await open(props, store)
    await press('Save project')
    expect(JSON.stringify(renderer.toJSON())).toContain('Browser storage is full')
    expect(keepStoragePersistent).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
    full = false
    await press('Save project')
    expect(JSON.stringify(renderer.toJSON())).toContain('Saved on this browser.')
    expect(keepStoragePersistent).toHaveBeenCalledTimes(1)
    expect(props.onSaved).toHaveBeenCalledExactlyOnceWith(project)
  })
  it('moves older saves over, then loads and removes one', async () => {
    const storage = older([project, { ...project, name: 'After' }])
    const props = options()
    await open(props)
    expect(storage.has(KEY)).toBe(false)
    expect(saves()).toEqual(['After', 'Before'])
    await press('Load project')
    expect(props.onLoad).toHaveBeenCalledExactlyOnceWith({ ...project, name: 'After' })
    await press('Remove save')
    await press('Confirm removal')
    expect(saves()).toEqual(['Before'])
  })
  it('copies readable older saves and leaves a damaged collection as it was', async () => {
    const storage = older([{ broken: true }, project])
    const data = storage.get(KEY)
    const props = options()
    await open(props)
    expect(JSON.stringify(renderer.toJSON())).toContain('Some older saves in this browser are unreadable')
    expect(storage.get(KEY)).toBe(data)
    await press('Load project')
    expect(props.onLoad).toHaveBeenCalledExactlyOnceWith(project)
    await press('Save project')
    expect(JSON.stringify(renderer.toJSON())).toContain('Saved on this browser.')
    expect(storage.get(KEY)).toBe(data)
  })
  it('rejects a delayed project load after intervening edits, then accepts a fresh request', async () => {
    let done!: (value: string) => void
    const next = JSON.stringify({ ...project, name: 'Saved copy' })
    const read = new Promise<string>((resolve) => {
      done = resolve
    })
    const props = options()
    act(() => {
      renderer = create(files(props))
    })
    choose(0, { size: next.length, text: () => read })
    act(() => renderer.update(files({ ...props, project: { ...project, name: 'New edit' } })))
    await act(async () => done(next))
    expect(props.onLoad).not.toHaveBeenCalled()
    expect(JSON.stringify(renderer.toJSON())).toContain('Your edits were kept')
    await act(async () => choose(0, { size: next.length, text: async () => next }))
    expect(props.onLoad).toHaveBeenCalledExactlyOnceWith({ ...project, name: 'Saved copy' })
  })
  it('keeps a drawing started during a footprint read and leaves the inventories intact', async () => {
    let finish!: (value: ImportedCollection) => void
    vi.mocked(readGeoFile).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const props = options()
    act(() => {
      renderer = create(files(props))
    })
    choose(1, { size: 120 })
    act(() => renderer.update(files({ ...props, suspended: true })))
    await act(async () =>
      finish({
        name: 'Late',
        skipped: 0,
        collection: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: site, properties: {} }] },
      }),
    )
    expect(props.onInventory).not.toHaveBeenCalled()
    expect(JSON.stringify(renderer.toJSON())).toContain('The study changed')
  })
  it('refuses oversized files before asking the parser to allocate the content', () => {
    const props = options()
    const text = vi.fn()
    act(() => {
      renderer = create(files(props))
    })
    choose(0, { size: 25000001, text })
    expect(JSON.stringify(renderer.toJSON())).toContain('25 MB')
    expect(text).not.toHaveBeenCalled()
    choose(1, { size: 10000001, text })
    expect(JSON.stringify(renderer.toJSON())).toContain('10 MB')
    expect(readGeoFile).not.toHaveBeenCalled()
  })
})
