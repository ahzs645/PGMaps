import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import { dispatchAction, startHistory } from '../lib/controlHistory'
import { encodeScoreBuilderShareState, type ScoreBuilderShareState } from '../lib/shareState'
import {
  controlHistoryAtom,
  controlStateAtom,
  historyStatusAtom,
  shareLinkAppliedAtom,
  shareTokenAtom,
} from './controls'

const initial = () => startHistory(createInitialScoreBuilderState(new URLSearchParams('w=0'), 'index'))

const share: ScoreBuilderShareState = {
  version: 1,
  boundarySource: 'census',
  healthBoundaryLevel: 'chsa',
  censusBoundaryLevel: 'ct',
  enabledDataSources: ['parks'],
  selectedNetworks: [],
  weights: { parkDensity: 40 },
}

describe('the score builder’s control atoms', () => {
  it('reads the state and the undo status from the history', () => {
    const registry = testRegistry({ initialValues: [[controlHistoryAtom, initial()]] })
    expect(registry.get(historyStatusAtom)).toEqual({ canUndo: false, canRedo: false })
    registry.update(controlHistoryAtom, (h) =>
      dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 30 }, 0),
    )
    expect(registry.get(controlStateAtom).weights.crimeDensity).toBe(30)
    expect(registry.get(historyStatusAtom)).toEqual({ canUndo: true, canRedo: false })
  })

  it('keeps the same undo status object while neither flag changes', () => {
    const registry = testRegistry({ initialValues: [[controlHistoryAtom, initial()]] })
    const seen: unknown[] = []
    registry.subscribe(historyStatusAtom, (status) => seen.push(status), { immediate: true })
    registry.update(controlHistoryAtom, (h) =>
      dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 10 }, 0),
    )
    registry.update(controlHistoryAtom, (h) =>
      dispatchAction(h, { type: 'setWeight', metric: 'crimeDensity', value: 20 }, 1),
    )
    registry.update(controlHistoryAtom, (h) => dispatchAction(h, { type: 'setSearchQuery', query: 'x' }, 2))
    expect(seen).toEqual([
      { canUndo: false, canRedo: false },
      { canUndo: true, canRedo: false },
    ])
  })

  it('applies a share link over the state with no undo step, once', async () => {
    const token = await encodeScoreBuilderShareState(share)
    const registry = testRegistry({
      initialValues: [
        [controlHistoryAtom, initial()],
        [shareTokenAtom, token],
      ],
    })
    expect(await settledValue(registry, shareLinkAppliedAtom)).toEqual(share)
    const state = registry.get(controlStateAtom)
    expect(state.boundarySource).toBe('census')
    expect(state.censusBoundaryLevel).toBe('ct')
    expect(state.weights.parkDensity).toBe(40)
    expect(registry.get(controlHistoryAtom).past).toEqual([])
  })

  it('changes nothing for a malformed token, or with none', async () => {
    for (const token of ['not-a-token', null]) {
      const history = initial()
      const registry = testRegistry({
        initialValues: [
          [controlHistoryAtom, history],
          [shareTokenAtom, token],
        ],
      })
      const result = await settled(registry, shareLinkAppliedAtom)
      expect(result._tag).toBe('Success')
      expect(registry.get(controlHistoryAtom)).toBe(history)
    }
  })
})
