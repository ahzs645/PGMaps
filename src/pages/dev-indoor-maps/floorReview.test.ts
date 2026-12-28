import { describe, expect, it } from 'vitest'
import {
  readReview,
  exportDecisions,
  reviewPins,
  readDecisions,
  initialDecisions,
  optionsFor,
  type ReviewFile,
  type ReviewItem,
} from './floorReview'

const pin: ReviewItem = {
  id: 'label-1',
  name: 'Room 1',
  kind: 'identity',
  status: 'review',
  at: [1, 2],
  note: '',
  outline: '',
  use: '',
  span: 10,
}
function scan(...items: ReviewItem[]): ReviewFile {
  return {
    version: 1,
    revision: '0123456789abcdef',
    views: { one: { title: 'One', labels: [], bounds: [0, 0, 2, 2], lines: '', original: '', fills: {}, items } },
  }
}
describe('Local floor decisions', () => {
  it('rejects duplicate pins and invalid coordinates before an answer can be attached', () => {
    expect(() => readReview(scan(pin, pin))).toThrow()
    expect(() => readReview(scan({ ...pin, at: [NaN, 0] }))).toThrow()
    expect(() => readReview(scan())).toThrow()
  })
  it('takes the two conflicting IDs from their own drawing and highlights them first', () => {
    const clash = { ...pin, id: 'label-2', name: 'Room 2', conflict: 'Room 3' }
    const first = reviewPins(readReview(scan(pin, clash)))[0]
    expect(first.item).toEqual(clash)
    expect(optionsFor(first.item)).toEqual(['Keep Room 2', 'Use Room 3', 'Other'])
  })
  it('keeps the destination choices attached to each vestibule pin', () => {
    const entry = { ...pin, kind: 'vestibule' as const, choices: ['Keep shared', 'Join 09-284', 'Join 09-282'] }
    const [current] = reviewPins(readReview(scan(entry)))
    expect(optionsFor(current.item)).toEqual(entry.choices)
    const resolved = { ...entry, status: 'resolved' as const, accepted: 'Keep shared' }
    const file = readReview(scan(resolved))
    expect(initialDecisions(file)[entry.id].answer).toBe('Keep shared')
    expect(() => readReview(scan({ ...resolved, accepted: 'Invalid choice' }))).toThrow()
  })
  it('restricts unsupported floor openings to checking the drawing or keeping the gap', () => {
    const edge = { ...pin, kind: 'edge' as const, status: 'protected' as const, choices: ['Simplify finish'] }
    expect(optionsFor(edge)).toEqual(['Keep clear', 'Check drawing'])
    expect(optionsFor({ ...edge, status: 'review' })).toContain('Simplify finish')
    expect(optionsFor({ ...edge, status: 'fixed' })).toContain('Restore detail')
  })
  it('exports notes for this scan only, including undecided pins', () => {
    const file = scan(pin)
    const saved = readDecisions(
      JSON.stringify({ [pin.id]: { note: 'Check east wall', answer: '' }, other: { note: 'old', answer: 'Yes' } }),
    )
    expect(JSON.parse(exportDecisions(file, saved))).toMatchObject({
      revision: file.revision,
      decisions: [{ id: pin.id, note: 'Check east wall', at: [1, 2] }],
    })
    expect(() => readDecisions('{"wrong":5}')).toThrow()
  })
})
