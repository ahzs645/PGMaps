import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { practicePlan } from '../scenarios'
import { selection, type Note } from '../selection'
import type { ProjectInfo } from '../../block-planning/store'
import { atHref, tabAt, tabState, WORKSPACE_TABS } from './tabs'

const plan = practicePlan('princeGeorge')
const block = plan.blocks[0]
const { pick } = selection(plan, block.id, 'deferred')!
const project = { id: 'p1', name: 'Test', revision: 1, pick } as ProjectInfo
const tab = (id: string) => WORKSPACE_TABS.find((t) => t.id === id)!

describe('the forestry workspace’s tabs', () => {
  it('names one page per tab, apart from the planner’s two', () => {
    expect(tabAt('/dev/forestry/', null)?.id).toBe('plan')
    expect(tabAt('/dev/forestry/eca', 'legal')?.id).toBe('eca')
    expect(tabAt('/dev/forestry/block-planning', null)?.id).toBe('blocks')
    expect(tabAt('/dev/forestry/block-planning/', 'legal')?.id).toBe('legal')
    expect(tabAt('/dev/forestry/airphotos', null)).toBeUndefined()
  })
  it('counts the cutblock editor as block work, without calling it the planner', () => {
    expect(tabAt('/dev/forestry/cutblock-editor', null)?.id).toBe('blocks')
    expect(atHref(tab('blocks'), '/dev/forestry/cutblock-editor')).toBe(false)
  })
  it('opens a check on the working block and schedule', () => {
    expect(tabState(tab('timber-volume'), { project, plan, rows: [] as Note[] })).toMatchObject({
      forestryRequest: { projectId: 'p1', pick: { blockId: block.id, scheduleId: 'deferred' }, tool: 'timber-volume' },
    })
  })
  it('asks nothing of a check when the schedule leaves the block standing', () => {
    const standing = plan.schedules.find((s) => !selection(plan, block.id, s.id)!.active)!
    const left = { ...project, pick: selection(plan, block.id, standing.id)!.pick }
    expect(tabState(tab('timber-volume'), { project: left, plan, rows: [] })).toBeNull()
    expect(tabState(tab('legal'), { project: left, plan, rows: [] })).toMatchObject({ forestryStep: 'review' })
  })
  it('leads only to pages the site serves', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    for (const { href } of WORKSPACE_TABS) expect(app).toContain(`path="${href}"`)
  })
})
