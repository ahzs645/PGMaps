import { describe, expect, it } from 'vitest'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import {
  UNDO_HISTORY_LIMIT,
  WEIGHT_COALESCE_MS,
  applyAction,
  dispatchAction,
  redo,
  startHistory,
  undo,
  type ControlHistory,
} from './controlHistory'

const start = (): ControlHistory => startHistory(createInitialScoreBuilderState(new URLSearchParams('w=0'), 'index'))

describe('the score builder’s undo history', () => {
  it('takes one step for an action that changes the index, and undo and redo walk it', () => {
    const h0 = start()
    const h1 = dispatchAction(h0, { type: 'setWeight', metric: 'crimeDensity', value: 30 }, 0)
    expect(h1.past).toEqual([h0.present])
    expect(h1.present.weights.crimeDensity).toBe(30)

    const back = undo(h1)
    expect(back.present).toEqual(h0.present)
    expect(back.past).toEqual([])
    expect(back.future).toEqual([h1.present])

    const forward = redo(back)
    expect(forward.present).toEqual(h1.present)
    expect(forward.past).toEqual([back.present])
    expect(forward.future).toEqual([])
  })

  it('takes no step for a view-only action, applied tracked or not', () => {
    const h0 = start()
    const tracked = dispatchAction(h0, { type: 'setSearchQuery', query: 'Hart' }, 0)
    expect(tracked.past).toEqual([])
    expect(tracked.present.searchQuery).toBe('Hart')
    expect(applyAction(h0, { type: 'setWeight', metric: 'crimeDensity', value: 30 }).past).toEqual([])
  })

  it('makes a drag on one metric one step, and a pause or another metric a new one', () => {
    let h = start()
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 10 }, 0)
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 20 }, 500)
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 30 }, 1000)
    expect(h.past).toHaveLength(1)
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 40 }, 1000 + WEIGHT_COALESCE_MS)
    expect(h.past).toHaveLength(2)
    h = dispatchAction(h, { type: 'setWeight', metric: 'parkDensity', value: 5 }, 1000 + WEIGHT_COALESCE_MS + 1)
    expect(h.past).toHaveLength(3)
    expect(undo(undo(undo(h))).present.weights.crimeDensity ?? 0).toBe(0)
  })

  it('starts a new step after an undo, even on the metric just dragged', () => {
    let h = start()
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 10 }, 0)
    h = undo(h)
    h = dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 20 }, 1)
    expect(h.past).toHaveLength(1)
    expect(h.future).toEqual([])
  })

  it('clears redo on a new step but not on a continued drag', () => {
    let h = start()
    h = dispatchAction(h, { type: 'toggleScoreFilter', filter: 'requirePopulation' }, 0)
    h = undo(h)
    expect(h.future).toHaveLength(1)
    h = applyAction(h, { type: 'setSearchQuery', query: 'x' })
    expect(h.future).toHaveLength(1)
    h = dispatchAction(h, { type: 'toggleScoreFilter', filter: 'requireParks' }, 1)
    expect(h.future).toEqual([])
  })

  it(`keeps at most ${UNDO_HISTORY_LIMIT} steps, dropping the oldest`, () => {
    let h = start()
    for (let i = 0; i < UNDO_HISTORY_LIMIT + 5; i++) {
      h = dispatchAction(h, { type: 'toggleScoreFilter', filter: 'requirePopulation' }, i)
    }
    expect(h.past).toHaveLength(UNDO_HISTORY_LIMIT)
  })

  it('does nothing when there is nothing to undo or redo', () => {
    const h = start()
    expect(undo(h)).toBe(h)
    expect(redo(h)).toBe(h)
  })
})
