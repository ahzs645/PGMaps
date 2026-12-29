import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { createDemoProject } from '../terrain'
import type { RoadProject } from '../types'
import { UNDO_MERGE_MS, historyRows } from '../undoHistory'
import {
  cancelGesture,
  commitEdit,
  deleteCheckpoint,
  endGesture,
  openInTimeline,
  restoreCheckpoint,
  roadTimelineAtom,
  saveCheckpoint,
  shownTimelineAtom,
  startGesture,
  startTimeline,
  travelTimeline,
  type Timeline,
} from './workspace'

interface State {
  readonly value: number
}
const state = (value: number): State => ({ value })
const steps = (t: Timeline<State>) => t.history.past.length

describe('the road timeline', () => {
  it('merges typing within the merge window, and gives each ownStep edit its own step however quick', () => {
    let t = startTimeline(state(0))
    t = commitEdit(t, state(1), { at: 10_000 })
    t = commitEdit(t, state(2), { at: 10_100 })
    expect(steps(t)).toBe(1)
    t = commitEdit(t, state(3), { at: 10_200, ownStep: true })
    t = commitEdit(t, state(4), { at: 10_300, ownStep: true })
    expect(steps(t)).toBe(3)
    expect(travelTimeline(t, -1)!.project.value).toBe(3)
    // An edit that is not remembered (opening, undo) records nothing and keeps the redo list.
    const back = travelTimeline(t, -1)!
    expect(commitEdit(back, state(9), { remember: false, at: 20_000 }).history.future).toHaveLength(1)
    // A remembered edit clears it, merged into the last step or not.
    expect(commitEdit({ ...back, lastEdit: 20_000 }, state(9), { at: 20_001 }).history.future).toEqual([])
  })

  it('makes a drag one step however long it pauses between moves', () => {
    let t = startGesture(commitEdit(startTimeline(state(0)), state(1), { at: 1_000 }))
    let at = 100_000
    for (const value of [2, 3, 4]) t = commitEdit(t, state(value), { at: (at += UNDO_MERGE_MS * 4) })
    t = endGesture(t)
    expect(steps(t)).toBe(2)
    expect(travelTimeline(t, -1)!.project.value).toBe(1)
    // The next edit starts a step of its own rather than merging into the drag.
    expect(steps(commitEdit(t, state(5), { at: at + 1 }))).toBe(3)
  })

  it('puts Escape back on the very state the drag started from, with no step and the redo list kept', () => {
    let t = commitEdit(startTimeline(state(0)), state(1), { at: 1_000 })
    t = commitEdit(t, state(2), { at: 5_000 })
    t = travelTimeline(t, -1)!
    const before = t.project
    const found = t.history
    t = startGesture(t)
    t = commitEdit(t, state(7), { at: 9_000 })
    t = commitEdit(t, state(8), { at: 19_000 })
    expect(t.history.future).toEqual([])
    const cancelled = cancelGesture(t)
    expect(cancelled.project).toBe(before)
    expect(cancelled.history).toEqual(found)
    expect(cancelled.gesture).toBeNull()
    expect(travelTimeline(cancelled, 1)!.project.value).toBe(2)
    // A drag that moved nothing changes no revision.
    const still = startGesture(cancelled)
    expect(cancelGesture(still).revision).toBe(still.revision)
  })

  it('names steps by comparing states when an edit gave no label', () => {
    let t = commitEdit(startTimeline(state(0)), state(1), { at: 1_000, label: 'Typed' })
    t = commitEdit(t, state(5), { at: 9_000 })
    const rows = historyRows(t.history, t.project, (a, b) => `${a.value} to ${b.value}`)
    expect(rows.map((row) => row.label)).toEqual(['Earliest state kept', 'Typed', '1 to 5'])
  })

  it('refuses a jump past the history, and returns to a checkpoint as one step of its own', () => {
    let t = commitEdit(startTimeline(state(0)), state(1), { at: 1_000 })
    expect(travelTimeline(t, -2)).toBeNull()
    t = saveCheckpoint(t, { id: 'a', name: 'Start', state: state(0), at: 2_000 })
    t = commitEdit(t, state(2), { at: 3_000 })
    t = restoreCheckpoint(t, state(0), 'Returned to checkpoint Start', 3_010)
    expect(t.project.value).toBe(0)
    expect(t.history.past.at(-1)?.label).toBe('Returned to checkpoint Start')
    const following = commitEdit(t, state(3), { at: 3_020 })
    expect(steps(following)).toBe(steps(t) + 1)
    expect(deleteCheckpoint(t, 'a').checkpoints).toEqual([])
  })

  it('starts another project afresh: no history, drag or checkpoints', () => {
    let t = commitEdit(startTimeline(state(0)), state(1), { at: 1_000 })
    t = startGesture(saveCheckpoint(t, { id: 'a', name: 'A', state: state(1), at: 2_000 }))
    const opened = openInTimeline(t, state(9))
    expect(opened.history).toEqual({ past: [], future: [] })
    expect(opened.gesture).toBeNull()
    expect(opened.checkpoints).toEqual([])
    expect(opened.revision).toBe(t.revision + 1)
  })
})

describe('the timeline atom', () => {
  it('keeps checkpoints in the session only, never in the project', () => {
    const project = createDemoProject()
    const t = saveCheckpoint(startTimeline(project), { id: 'a', name: 'A', state: project, at: 1 })
    expect(t.project).toBe(project)
    expect(JSON.stringify(t.project)).not.toContain('checkpoint')
  })

  it('shows the page a new value only when what it draws changes, not when a drag starts or ends', () => {
    const registry = testRegistry()
    const project = createDemoProject()
    registry.set(roadTimelineAtom, startTimeline<RoadProject>(project))
    const shown: unknown[] = []
    const release = registry.subscribe(shownTimelineAtom, (value) => shown.push(value), { immediate: true })
    registry.set(roadTimelineAtom, startGesture(registry.get(roadTimelineAtom)!))
    registry.set(roadTimelineAtom, endGesture(registry.get(roadTimelineAtom)!))
    expect(shown).toHaveLength(1)
    registry.set(roadTimelineAtom, commitEdit(registry.get(roadTimelineAtom)!, { ...project }, { at: 5_000 }))
    expect(shown).toHaveLength(2)
    expect(shown[1]).toMatchObject({ canUndo: true, canRedo: false, revision: 1 })
    release()
  })
})
