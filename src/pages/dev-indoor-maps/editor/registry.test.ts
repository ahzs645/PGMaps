import { MapPin } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'
import { runChecks, searchParts, textMatches, type Check, type SearchItem, type StepPart } from './registry'

const item = (kind: string, id: string): SearchItem => ({ kind, id, name: id, icon: MapPin, open: () => {} })
const part = (step: StepPart['steps'][number], items: SearchItem[]): StepPart => ({
  steps: [step],
  search: () => items,
})
const check = (id: string, run: Check['run']): Check => ({ id, title: id, explain: '', run })

describe('searchParts', () => {
  it('lists the open step’s own first and shows each heading once', () => {
    const parts = [
      part('paths', [item('Paths', 'a'), item('Doors', 'd')]),
      part('offices', [item('Offices', 'o'), item('Doors', 'd'), item('Doors', 'e')]),
    ]
    const kinds = (step: 'paths' | 'offices') => searchParts(parts, 'xx', step).map((i) => i.kind + i.id)
    expect(kinds('paths')).toEqual(['Pathsa', 'Doorsd', 'Doorse', 'Officeso'])
    expect(kinds('offices')).toEqual(['Officeso', 'Doorsd', 'Doorse', 'Pathsa'])
  })
  it('puts an exact name before the open step’s own', () => {
    const parts = [
      part('offices', [item('Offices', 'Books')]),
      part('walk', [item('Rooms', '04-240'), item('Rooms', '07-240')]),
    ]
    expect(searchParts(parts, '07-240', 'offices').map((i) => i.id)).toEqual(['07-240', '04-240', 'Books'])
  })
  it('waits for two letters', () => {
    expect(searchParts([part('paths', [item('Paths', 'a')])], ' a ', 'paths')).toEqual([])
  })
  it('matches the beginnings of words in any order, without accents', () => {
    expect(textMatches('North road to Résidence', 'resid nor')).toBe(true)
    expect(textMatches('North road', 'oad')).toBe(false)
    expect(textMatches('North road', '-')).toBe(false)
  })
})

describe('runChecks', () => {
  it('gives the page a turn between slices and reports as it goes', async () => {
    let clock = 0
    const turn = vi.fn(async () => {})
    const onDone = vi.fn()
    const slow = check('slow', function* () {
      for (let i = 0; i < 6; i++) {
        clock += 5
        yield i === 4 ? { id: 'four', name: 'Four' } : undefined
      }
    })
    const results = await runChecks([slow, check('quick', () => [{ id: 'q', name: 'Q' }])], {
      now: () => clock,
      turn,
      onDone,
    })
    // Six pieces of 5 ms make three slices, and each check ends with a turn.
    expect(turn).toHaveBeenCalledTimes(5)
    expect(onDone).toHaveBeenCalledTimes(2)
    expect(results?.map((r) => [r.check.id, r.problems.map((p) => p.id)])).toEqual([
      ['slow', ['four']],
      ['quick', ['q']],
    ])
  })
  it('goes on after a check that fails', async () => {
    const bad = check('bad', () => {
      throw Error('no')
    })
    const results = await runChecks([bad, check('good', () => [])], { turn: async () => {} })
    expect(results?.map((r) => !!r.failed)).toEqual([true, false])
  })
  it('stops once it is told to', async () => {
    const stop = new AbortController()
    const later = vi.fn(() => [])
    const results = await runChecks([check('one', () => []), check('two', later)], {
      signal: stop.signal,
      turn: async () => stop.abort(),
    })
    expect(results).toBeUndefined()
    expect(later).not.toHaveBeenCalled()
  })
})
