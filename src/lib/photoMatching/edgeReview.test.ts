import { it, expect } from 'vitest'
import { compareReviews, type EdgeReview } from './edgeReview'

it('compares independent views only and keeps camera positions out of the review file', () => {
  const r: EdgeReview = {
    eye: [0, 0, 0],
    width: 100,
    height: 100,
    unsupported: [{ kind: 'door', id: 123, total: 4, unsupported: 3 }],
    extra: [{ segment: { x: 20, y: 15, u: 95, v: 14 }, a: [-2, 0, -10], b: [4, 0, -10] }],
  }
  const shifted: EdgeReview = { ...r, eye: [2, 0, 0], extra: [{ ...r.extra[0], a: [3, 0, -10], b: [-1, 0, -10] }] }
  expect(compareReviews([r, r]).repeated).toHaveLength(0)
  const review = compareReviews([r, undefined, shifted])
  expect(review.repeated).toEqual([{ kind: 'door', id: 123, source: 'Revit', photos: [1, 3] }])
  expect(review.photoOnly[0].alsoIn).toEqual([3])
  expect(JSON.stringify(review)).not.toContain('eye')
  expect(
    compareReviews([r, { ...shifted, extra: [{ ...r.extra[0], a: [3, 0, -18], b: [-1, 0, -18] }] }]).photoOnly,
  ).toHaveLength(0)
})

it('reports roof context separately even when the same roof misses twice', () => {
  const view: EdgeReview = {
    eye: [0, 0, 0],
    width: 100,
    height: 60,
    extra: [],
    unsupported: [{ id: -1, kind: 'roofline', total: 1, unsupported: 1 }],
  }
  const result = compareReviews([view, { ...view, eye: [0, 0, 4] }])
  expect(result.repeated).toEqual([])
  expect(result.roofContext).toMatchObject([{ id: -1, photos: [1, 2] }])
})
