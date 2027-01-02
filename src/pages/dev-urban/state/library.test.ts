import { AsyncResult, type Atom, type AtomRegistry } from 'effect/reactivity'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { memoryStore } from '@/lib/state/memoryStore'
import { testRegistry, tick } from '@/lib/state/testing'
import type { StudioProject } from '../project'
import { presetProfile } from '../street/profile'
import {
  MAX_DRAFTS,
  STUDIO_PLACE,
  adoptAtom,
  dropDraftAtom,
  keepDraftAtom,
  lastDraftAtom,
  openProjectAtom,
  removeProjectAtom,
  saveProjectAtom,
  savedNamesAtom,
} from './library'

const project: StudioProject = {
  format: 'urban-studio-v1',
  name: 'North block',
  colorMode: 'height',
  street: presetProfile(),
  scenario: { site: siteRectangle([12, 49], 80, 50), baseline: [], proposed: [], floorHeightM: 3, corridor: null },
}
let store: ReturnType<typeof memoryStore>
let registry: AtomRegistry.AtomRegistry
beforeEach(() => {
  store = memoryStore()
  registry = testRegistry({ store })
})
afterEach(() => registry.dispose())
const kept = () => store.contents(STUDIO_PLACE)

async function settle<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) {
  for (let n = 0; n < 200; n++) {
    const result = registry.get(atom)
    if (result._tag !== 'Initial' && !result.waiting) return result
    await tick(5)
  }
  throw Error('The atom did not settle.')
}
async function run<Arg, A, E>(atom: Atom.AtomResultFn<Arg, A, E>, arg: Arg) {
  const release = registry.mount(atom)
  registry.set(atom, arg)
  const result = await settle(atom)
  release()
  return result
}
const value = <A, E>(result: AsyncResult.AsyncResult<A, E>) => {
  if (result._tag !== 'Success') throw Error('Expected a success: ' + JSON.stringify(result))
  return result.value
}
/** The names as a fresh visit reads them. */
const names = async () => {
  const visit = testRegistry({ store })
  const held = registry
  registry = visit
  const list = value(await settle(savedNamesAtom))
  registry = held
  visit.dispose()
  return list
}

it('saves, replaces, opens and removes a project by name', async () => {
  await run(saveProjectAtom, project)
  await run(saveProjectAtom, { ...project, name: 'East block' })
  await run(saveProjectAtom, { ...project, colorMode: 'use' })
  expect(await names()).toEqual(['East block', 'North block'])
  expect(value(await run(openProjectAtom, 'North block'))).toMatchObject({ name: 'North block', colorMode: 'use' })
  await run(removeProjectAtom, 'North block')
  expect(await names()).toEqual(['East block'])
  expect((await run(openProjectAtom, 'North block'))._tag).toBe('Failure')
  expect((await run(saveProjectAtom, { ...project, name: ' ' }))._tag).toBe('Failure')
})

it('leaves an unreadable save in place while the others open and save', async () => {
  kept().set('saved-Broken', { format: 'urban-studio-v1' })
  await run(saveProjectAtom, project)
  expect((await run(openProjectAtom, 'Broken'))._tag).toBe('Failure')
  expect(value(await run(openProjectAtom, project.name)).name).toBe(project.name)
  expect(kept().get('saved-Broken')).toEqual({ format: 'urban-studio-v1' })
})

it('copies older saves once, keeps both versions of a name and does not bring back a removed copy', async () => {
  await run(saveProjectAtom, { ...project, colorMode: 'use' })
  const older = [project, { ...project, name: 'East block' }]
  await run(adoptAtom, older)
  expect(await names()).toEqual(['East block', 'North block', 'North block (2)'])
  expect(value(await run(openProjectAtom, 'North block')).colorMode).toBe('use')
  expect(value(await run(openProjectAtom, 'North block (2)')).colorMode).toBe('height')
  await run(removeProjectAtom, 'East block')
  await run(adoptAtom, older)
  expect(await names()).toEqual(['North block', 'North block (2)'])
})

it('keeps the last of several quick edits, offers the newest copy and caps what earlier visits left', async () => {
  for (let n = 0; n < MAX_DRAFTS + 2; n++)
    kept().set('draft-old' + n, { savedAt: '2026-01-0' + (n + 1) + 'T00:00:00Z', project })
  kept().set('draft-newer', { savedAt: '2099-01-01T00:00:00Z', project: { format: 'urban-studio-v9' } })
  const release = registry.mount(keepDraftAtom)
  registry.set(keepDraftAtom, { id: 'now', project: { ...project, name: 'First' } })
  await tick(20)
  registry.set(keepDraftAtom, { id: 'now', project: { ...project, name: 'Second' }, replaces: 'old6' })
  expect(value(await settle(keepDraftAtom)).name).toBe('Second')
  release()
  expect(kept().has('draft-old6')).toBe(false)
  expect([...kept().keys()].filter((key) => key.startsWith('draft-'))).toHaveLength(MAX_DRAFTS)
  expect(value(await settle(lastDraftAtom))).toMatchObject({ id: 'now', project: { name: 'Second' } })
  await run(dropDraftAtom, 'now')
  expect(kept().has('draft-now')).toBe(false)
  expect(kept().has('draft-newer')).toBe(true)
})
