import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { samplePlan, emptyPlan } from './plan'
import { setEntry } from './edits'
import { changeProject, loadWorkspace, projectWriter, rememberPick, updateCheck } from './store'
import { roadRevision, selection, type Note } from '../forestry-plan/selection'

const database = new Dexie('pgmaps-block-planning')
database.version(1).stores({ plans: '' })
const store = database.table('plans')
const plan = samplePlan()
const pick = selection(plan, 'block-1', 'deferred')!.pick
const volume: Note = { pick, date: '2026-12-21', tool: 'timber-volume', summary: 'Trial' }
const road: Note = {
  ...volume,
  tool: 'road-design',
  road: {
    name: 'Road 1',
    project: 'Access',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-122, 53],
        [-122, 54],
      ],
    },
  },
}
const visual: Note = { ...volume, tool: 'visual-quality', routeRevision: roadRevision(road.road) }
beforeEach(async () => {
  await store.clear()
})

describe('forestry project storage', () => {
  it('reads a legacy current plan in place and switches projects without losing choices or results', async () => {
    await store.put(plan, 'current')
    const old = await loadWorkspace()
    expect(old.plan.blocks[0].name).toEqual(plan.blocks[0].name)
    await rememberPick(old.project, pick)
    const updated = await updateCheck(old.project, volume)
    const other = await changeProject(updated, { kind: 'create', file: { name: 'My block plan', plan, rows: [] } })
    expect(other.name).toBe('My block plan (2)')
    expect((await loadWorkspace()).rows).toEqual([])
    await changeProject(other, { kind: 'open', id: old.project.id })
    const reopened = await loadWorkspace()
    expect(reopened.project.pick).toEqual(pick)
    expect(reopened.rows).toEqual([volume])
    expect(reopened.projects).toHaveLength(2)
    expect(await store.get('current')).toEqual(plan)
  })
  it('rejects a stale editor and results for an identical block in a different project', async () => {
    const a = await loadWorkspace()
    const stale = projectWriter(a.project)
    const b = await changeProject(a.project, { kind: 'create', file: { name: 'Test', plan, rows: [] } })
    await expect(stale.save(emptyPlan())).rejects.toThrow('another tab')
    await expect(updateCheck(a.project, volume)).rejects.toThrow('another tab')
    const editor = projectWriter(b)
    await Promise.all([editor.save(plan), editor.save(setEntry(plan, 'proposed', 'block-1', { year: 2031 }))])
    const fresh = await loadWorkspace()
    expect(fresh.plan.schedules[1].entries['block-1'].year).toBe(2031)
    await expect(updateCheck(fresh.project, volume)).rejects.toThrow('changed')
    expect(fresh.projects).toHaveLength(1)
  })
  it('renames a project and rolls back a switch to a missing plan', async () => {
    const initial = await loadWorkspace()
    const saved = await projectWriter(initial.project).save(plan, pick)
    const named = await changeProject(saved, { kind: 'rename', name: 'Prince George' })
    const copy = await changeProject(named, { kind: 'create', file: { name: 'Copy', plan, rows: [volume] } })
    await store.delete('plan:' + named.id)
    await expect(changeProject(copy, { kind: 'open', id: named.id })).rejects.toThrow()
    expect((await loadWorkspace()).project).toEqual(copy)
    expect((await loadWorkspace()).rows).toEqual([volume])
    expect((await loadWorkspace()).projects[1].name).toBe('Prince George')
  })
  it('invalidates the related visual observation after re-routing or removal and leaves other checks alone', async () => {
    const first = await loadWorkspace()
    const created = await projectWriter(first.project).save(plan)
    const a = await updateCheck(created, volume)
    const b = await updateCheck(a, road)
    const c = await updateCheck(b, visual)
    expect((await loadWorkspace()).rows).toEqual([visual, road, volume])
    const changed: Note = {
      ...road,
      road: {
        ...road.road!,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-122, 53],
            [-121, 54],
          ],
        },
      },
    }
    const d = await updateCheck(c, changed)
    await expect(updateCheck(d, visual)).rejects.toThrow('changed')
    expect((await loadWorkspace()).rows).toEqual([changed, volume])
    const e = await updateCheck(d, { ...visual, routeRevision: roadRevision(changed.road) })
    await updateCheck(e, changed, true)
    expect((await loadWorkspace()).rows).toEqual([volume])
  })
  it('removes only the chosen project and gives a fresh ID when the last is removed', async () => {
    const first = await loadWorkspace()
    const saved = await projectWriter(first.project).save(plan)
    const other = await changeProject(saved, { kind: 'create', file: { name: 'Trial', plan, rows: [volume] } })
    const active = await changeProject(other, { kind: 'remove' })
    expect(active.id).toBe(saved.id)
    expect(await store.get('checks:' + other.id)).toBeUndefined()
    const blank = await changeProject(active, { kind: 'remove' })
    expect(blank.id).not.toBe(active.id)
    expect((await loadWorkspace()).plan.blocks).toHaveLength(0)
  })
  it('does not overwrite a readable plan with an invalid edit and keeps project management available for recovery', async () => {
    const editor = projectWriter((await loadWorkspace()).project)
    const saved = await editor.save(plan)
    const draft = { ...plan, blocks: plan.blocks.map((block) => ({ ...block, name: 'x'.repeat(201) })) }
    await expect(editor.save(draft)).rejects.toThrow('200')
    expect((await loadWorkspace()).project).toEqual(saved)
    expect((await loadWorkspace()).plan.blocks[0].name).toBe(plan.blocks[0].name)
    await store.put(draft, 'current')
    const failed = await loadWorkspace()
    expect(failed.unreadable?.raw).toEqual(draft)
    await changeProject(failed.project, { kind: 'create', file: { name: 'Unrelated', plan, rows: [] } })
    expect((await loadWorkspace()).project.name).toBe('Unrelated')
    expect(await store.get('plan:' + saved.id)).toEqual(draft)
    const other = await loadWorkspace()
    const damaged = await changeProject(other.project, { kind: 'open', id: saved.id })
    expect((await loadWorkspace()).unreadable?.raw).toEqual(draft)
    await changeProject(damaged, { kind: 'remove' })
    expect((await loadWorkspace()).project.id).toBe(other.project.id)
  })
})
