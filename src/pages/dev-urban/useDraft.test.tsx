import { useState } from 'react'
import { RegistryContext } from '@effect/atom-react'
import type { AtomRegistry } from 'effect/reactivity'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { memoryStore } from '@/lib/state/memoryStore'
import { testRegistry, tick } from '@/lib/state/testing'
import type { StudioProject } from './project'
import { STUDIO_PLACE } from './state/library'
import { presetProfile } from './street/profile'
import { useDraft } from './useDraft'

const scenario = {
  site: siteRectangle([12, 49], 80, 50),
  baseline: [],
  proposed: [],
  floorHeightM: 3,
  corridor: null,
}
const start: StudioProject = {
  format: 'urban-studio-v1',
  name: 'Site study',
  colorMode: 'height',
  street: presetProfile(),
  scenario,
}
let store: ReturnType<typeof memoryStore>
let registry: AtomRegistry.AtomRegistry
let app: ReactTestRenderer
let listeners: Map<string, unknown>
let draft: ReturnType<typeof useDraft>
let edit: (project: StudioProject) => void
let current: StudioProject

function Page() {
  const [project, setProject] = useState(start)
  const value = useDraft({ project, ready: true, onRestore: setProject })
  // The test reads these only after each act has settled.
  /* eslint-disable react-hooks/globals */
  draft = value
  edit = setProject
  current = project
  /* eslint-enable react-hooks/globals */
  return value.notice
}
function visit() {
  registry = testRegistry({ store })
  act(() => {
    app = create(
      <RegistryContext.Provider value={registry}>
        <Page />
      </RegistryContext.Provider>,
    )
  })
}
function leave() {
  act(() => app.unmount())
  registry.dispose()
}
const wait = (ms = 30) => act(async () => void (await tick(ms)))
const press = (label: string) =>
  act(() =>
    app.root
      .findAllByType('button')
      .find((button) => button.children.includes(label))!
      .props.onClick(),
  )
const kept = () =>
  [...store.contents(STUDIO_PLACE).values()].map((value) => (value as { project: StudioProject }).project.name)

beforeEach(() => {
  store = memoryStore()
  listeners = new Map()
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: unknown) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('keeps nothing until an edit, warns until the copy is written and drops it when the edit is undone', async () => {
  visit()
  await wait()
  expect(draft.edited).toBe(false)
  expect(app.toJSON()).toBeNull()
  const edited = { ...start, scenario: { ...scenario, floorHeightM: 4 } }
  act(() => edit(edited))
  expect(listeners.has('beforeunload')).toBe(true)
  await wait(500)
  expect(kept()).toEqual(['Site study'])
  expect(listeners.has('beforeunload')).toBe(false)
  act(() => edit(start))
  await wait()
  expect(draft.edited).toBe(false)
  expect(kept()).toEqual([])
  act(() => edit(edited))
  await wait(500)
  act(() => draft.saved(edited))
  await wait()
  expect(kept()).toEqual([])
  leave()
})

it('offers the copy the last visit left, without letting new edits replace it', async () => {
  visit()
  await wait()
  act(() => edit({ ...start, name: 'Left open' }))
  await wait(500)
  leave()

  visit()
  await wait()
  expect(JSON.stringify(app.toJSON())).toContain('Left open')
  act(() => edit({ ...start, name: 'New work' }))
  await wait(500)
  expect(kept().sort()).toEqual(['Left open', 'New work'])
  press('Restore')
  expect(current.name).toBe('Left open')
  expect(draft.edited).toBe(true)
  await wait(500)
  expect(kept()).toEqual(['Left open'])
  leave()

  visit()
  await wait()
  press('Discard')
  await wait()
  expect(kept()).toEqual([])
  expect(app.toJSON()).toBeNull()
  leave()
})
