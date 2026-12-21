import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { loadStoredPlan } from '../../block-planning/store'
import { checkIds, keepNote, type Note, type PickedBlock } from '../selection'

export const readPlan = async () => (await loadStoredPlan())?.plan ?? null
export const savedPlanAtom = toolRuntime
  .atom(Effect.tryPromise({ try: readPlan, catch: (e) => e }))
  .pipe(Atom.withLabel('forestry:saved-plan'))

// Tab-local reading notes, never inputs to a run or review. Keep shapes exclusively in the plan.
const key = 'pgmaps-forestry-notes-v1'
export function notes(): Note[] {
  try {
    const rows = JSON.parse(sessionStorage.getItem(key) || '[]')
    return Array.isArray(rows)
      ? rows.filter(
          (n) =>
            n?.pick &&
            (n.tool === 'impact' || checkIds.includes(n.tool)) &&
            typeof n.summary === 'string' &&
            typeof n.date === 'string',
        )
      : []
  } catch {
    return []
  }
}
export function saveNotes(rows: Note[]) {
  try {
    sessionStorage.setItem(key, JSON.stringify(rows))
  } catch {
    throw Error('This tab could not keep the result. Copy it before leaving.')
  }
}
export function recordNote(note: Note) {
  saveNotes(keepNote(notes(), note))
}

const choiceKey = 'pgmaps-forestry-choice-v1'
export function lastChoice(): PickedBlock | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(choiceKey) || 'null') ?? undefined
  } catch {
    return undefined
  }
}
export function remember(pick: PickedBlock) {
  try {
    sessionStorage.setItem(choiceKey, JSON.stringify(pick))
  } catch {
    // Navigation state still carries the selection when the tab disallows storage.
  }
}
