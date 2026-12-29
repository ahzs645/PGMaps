import { describe, expect, it } from 'vitest'
import { hallFaces, shownParts, type Hall } from './hallFrames'
import hallData from './indoor-halls.json'
import { halls } from './indoorMaterials'

const named = (id: string) => halls.find((hall) => hall.id === id)!
const only = (hall: Hall, what: string | RegExp): Hall => ({
  ...hall,
  parts: hall.parts.filter((part) => (typeof what === 'string' ? part.what === what : what.test(part.what))),
})
const heights = (hall: Hall) => hallFaces(hall, '1').flatMap(({ corners }) => corners.map((corner) => corner[2]))

describe('Student Street and the ceilings of Building 07', () => {
  it('stands on Floor 1 and ends under its own roof', () => {
    const all = heights(named('student-street'))
    expect(Math.min(...all)).toBeGreaterThan(-0.01)
    expect(Math.min(...all)).toBeLessThan(0.05)
    expect(Math.max(...all)).toBeLessThan(12)
    expect(Math.max(...all)).toBeGreaterThan(7)
  })

  it('keeps the measurements of the flags that hung there and shows none of them', () => {
    const cloths = /cloth|flag|banner/i
    const drawn = hallData.halls as unknown as Hall[]
    const measured = drawn.find(({ id }) => id === 'student-street')!.parts.filter(({ what }) => cloths.test(what))
    expect(measured.flatMap(({ at }) => at ?? [])).toHaveLength(28)
    expect(shownParts(drawn)).toEqual(halls)
    expect(named('student-street').parts.filter(({ what }) => cloths.test(what))).toEqual([])
    // Only what is switched off is missing.
    expect(named('student-street').parts).toHaveLength(
      drawn.find(({ id }) => id === 'student-street')!.parts.length - measured.length,
    )
  })

  it('raises the seats of the Winter Garden in six equal rises of half a metre', () => {
    const [{ heights: steps }] = named('winter-garden').steps!
    expect(steps.map(([, to]) => to)).toEqual([0.5, 1, 1.5, 2, 2.5, 3])
    steps.forEach(([from, to], i) => {
      expect(from).toBeCloseTo((3 / 7) * (i + 1), 3)
      expect(to).toBeGreaterThan(from)
    })
  })

  it('shows the ceilings only from below, with their joints and lamps under the panels', () => {
    for (const id of ['ceiling-walk-07', 'ceiling-hall-07']) {
      const hall = named(id)
      for (const { normal } of hallFaces(hall, '1')) expect(normal[2]).toBeLessThan(0)
      const [panels] = heights(only(hall, 'Ceiling of plywood panels'))
      for (const h of heights(only(hall, /joints|downlights/))) {
        expect(h).toBeLessThan(panels)
        expect(h).toBeGreaterThan(panels - 0.01)
      }
    }
    const boards = only(named('winter-garden'), /^Ceiling of narrow boards/)
    expect(hallFaces(boards, '1').length).toBeGreaterThanOrEqual(3)
    for (const { normal } of hallFaces(boards, '1')) expect(normal[2]).toBeLessThan(0)
  })
})
