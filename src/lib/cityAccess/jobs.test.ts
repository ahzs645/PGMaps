import { describe, expect, it } from 'vitest'
import { jobsRange, jobsReached, meanShare, placeJobs } from './jobs'
import type { CityJobs } from './types'

describe('placeJobs', () => {
  const at = (area: string, workers: number) => ({ area, workers })
  it('gives what the known workplaces leave over to the public employers, evenly', () => {
    expect(placeJobs({ a: 100 }, [at('a', 30), at('a', 10)], [{ area: 'a' }, { area: 'a' }])).toEqual({
      known: [30, 10],
      uncounted: [30, 30],
      unplaced: 0,
    })
  })
  it('scales an area to the census where nobody is uncounted', () => {
    expect(placeJobs({ a: 80 }, [at('a', 30), at('a', 10)], []).known).toEqual([60, 20])
  })
  it('scales down where the workplaces hold more than the census found', () => {
    expect(placeJobs({ a: 20 }, [at('a', 30), at('a', 10)], [{ area: 'a' }])).toEqual({
      known: [15, 5],
      uncounted: [0],
      unplaced: 0,
    })
  })
  it('says how many jobs it could not place, and leaves areas apart', () => {
    expect(placeJobs({ a: 10, b: 7 }, [at('a', 5)], [])).toEqual({ known: [10], uncounted: [], unplaced: 7 })
    expect(placeJobs({ a: 10 }, [at('outside', 5)], []).known).toEqual([0])
  })
})

describe('jobs within reach', () => {
  const jobs = {
    total: 100,
    limits: [30, 45],
    reached: {
      usual: [
        [[1], [2], [3], [4]],
        [[5], [6], [7], [8]],
      ],
    },
    ranges: { usual: [[], [[0, 0.1]]] },
  } as unknown as CityJobs
  it('looks up the limit and the ways that count', () => {
    expect(jobsReached(jobs, 'usual', 30, { walk: true, bus: true, cycle: false })).toEqual([2])
    expect(jobsReached(jobs, 'usual', 45, { walk: true, bus: false, cycle: true })).toEqual([7])
    expect(jobsRange(jobs, 'usual', 45, { walk: true, bus: false, cycle: false })).toEqual([0, 0.1])
  })
  it('averages over people, not blocks', () => {
    expect(meanShare([10, 50], [3, 1], 100)).toBeCloseTo(0.2)
    expect(meanShare([10], [0], 100)).toBeNull()
  })
})
