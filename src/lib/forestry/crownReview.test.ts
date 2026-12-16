import { describe, expect, it } from 'vitest'
import { assignCrownReturns } from './crownAssignment'
import {
  applyCrownReviews,
  proposalId,
  reviewBearing,
  reviewedCrown,
  reviewQueue,
  suggestOutline,
  validProposal,
  type CrownProposal,
} from './crownReview'
import type { Crown } from './forestScene'

const top: CrownProposal = { kind: 'top', x: 0, y: 0, height: 16, bands: 4, repeats: 8 }
const column: CrownProposal = { kind: 'column', x: 4, y: 0, height: null, bands: 5, count: 11 }
const ground = new Int16Array(21 * 21).fill(200)
const points = Int16Array.of(20, 0, 1600, 1400, -20, 0, 1200, 1000, 320, 0, 500, 300)
const scan = { proposals: [top, column], ground, points }
const shape = { x: 0, y: 0, height: 16, radii: [2, 2, 3, 2, 1, 1, 1, 2] }
describe('reviewable forest reconstruction', () => {
  it('picks a shared viewing angle that avoids a tall southern foreground tree', () => {
    const south: Crown = [0, -5, 1, 22, 8]
    expect(reviewBearing([south], 0, 0, 1, 12, 38)).not.toBe(0)
    expect(reviewBearing([[0, -5, 1, 2, 8]], 0, 0, 1, 12, 38)).toBe(0)
  })
  it('uses height to separate overlapping crowns, abstains on ties and rejects points outside', () => {
    const trees: Crown[] = [
      [0, 0, 0, 10, 6],
      [3, 0, 0, 30, 6],
    ]
    const cloud = Int16Array.of(100, 0, 0, 1000, 100, 0, 0, 2000, 100, 0, 0, 400, 800, 0, 0, 1600)
    const result = assignCrownReturns(trees, cloud, 20)
    expect([...result.owner]).toEqual([0, 1, -1, -1])
    expect(result.assigned).toBe(2)
    const tie = assignCrownReturns(
      [
        [0, 0, 0, 16, 6],
        [2, 0, 0, 16, 6],
      ],
      cloud,
      20,
    )
    expect(tie.ambiguous).toBe(1)
    expect(tie.owner[0]).toBe(-1)
    expect(() => assignCrownReturns(trees, new Int16Array(3), 20)).toThrow()
  })
  it('only pairs mutual same-kind neighbours and requires consistent support', () => {
    const near = { ...top, x: 0.1 }
    const weak = { ...top, x: 4, repeats: 6 }
    const queue = reviewQueue([top, { ...top, x: 1 }, weak, column], [near, weak, { ...column, x: 4.8 }])
    expect(queue.filter((r) => r.paired)).toHaveLength(2)
    expect(queue.filter((r) => r.priority).map((r) => r.proposal)).toEqual([top])
    expect(validProposal({ ...top, x: NaN }, 20)).toBe(false)
    expect(validProposal({ ...column, bands: 2 }, 20)).toBe(false)
  })
  it('keeps low columns pending until a person supplies a height and validates terrain, geometry and edits', () => {
    expect(reviewedCrown(suggestOutline(column, points), ground)).toBeUndefined()
    for (const bad of [{ height: NaN }, { x: -11 }, { radii: [1] }, { radii: Array(8).fill(8) }]) {
      expect(reviewedCrown({ ...shape, ...bad }, ground)).toBeUndefined()
    }
    expect(reviewedCrown(shape, ground.slice().fill(-32768))).toBeUndefined()
    const tree = reviewedCrown(shape, ground)!
    expect(tree[2]).toBe(2)
    shape.radii.forEach((r, i) => expect((tree[4] * tree[5]!.reach[i]) / 2).toBeCloseTo(r))
  })
  it('approves exactly once, skips duplicates, ignores stale IDs and retains the source', () => {
    const id = proposalId(top)
    const choice = { status: 'accepted' as const, outline: shape }
    const baseline = [reviewedCrown({ ...shape, x: -2 }, ground)!]
    expect(applyCrownReviews(scan, baseline, { other: choice, [id]: { status: 'rejected' } }).trees).toBe(baseline)
    const result = applyCrownReviews(scan, baseline, { [id]: choice, [proposalId(column)]: choice })
    expect(result.trees).toHaveLength(2)
    expect(result.additions.get(id)?.[5]?.samples).toBe(2)
    expect(baseline[0][5]?.samples).toBe(0)
    expect(result.assignment?.owner).toEqual(Int32Array.of(1, 1, -1))
    expect(applyCrownReviews(scan, result.trees, { [id]: choice }).trees).toBe(result.trees)
  })
})
