import { describe, expect, it } from 'vitest'

import { lineCutter, type OutsideGroup } from '../outside'
import { outsideLines } from './outsideLines'

const more = { source: '', sure: 'high', material: 'concrete' } as const
const group = (own: Partial<OutsideGroup>): OutsideGroup => ({
  id: 'a',
  name: 'A',
  building: '1',
  on: 'main',
  origin: [10, 20],
  along: [1, 0],
  parts: [],
  ...own,
})

describe('a line of the drawing where the outside is cut', () => {
  const area = [[2, -1], [4, -1], [4, 1], [2, 1]] // prettier-ignore
  const cut = lineCutter([group({ cuts: [{ what: 'Wall', area, from: 1, to: 3, of: ['wall'] }] })], 'simple')

  it('keeps what lies before and after the cut', () => {
    const left = cut([10, 2, 20], [16, 2, 20], ['wall'])
    expect(left).toHaveLength(2)
    expect(left[0][1][0]).toBeCloseTo(12, 1)
    expect(left[1][0][0]).toBeCloseTo(14, 1)
  })

  it('goes whole where it is inside, on the edge of the cut too', () => {
    expect(cut([12.5, 2, 20], [13.5, 2, 20], ['wall'])).toEqual([])
    expect(cut([12, 3, 21], [14, 3, 21], ['wall'])).toEqual([])
  })

  it('stays above the cut, beside it, and where the cut takes something else', () => {
    for (const line of [
      cut([10, 4, 20], [16, 4, 20], ['wall']),
      cut([10, 2, 25], [16, 2, 25], ['wall']),
      cut([10, 2, 20], [16, 2, 20], ['glass']),
    ])
      expect(line).toHaveLength(1)
  })
})

it('has the edges of a block as a building, of a pane as an opening, and none of plants', () => {
  const ring = [[0, 0], [3, 0], [3, 2], [0, 2]] // prettier-ignore
  const lines = new Map(
    outsideLines(
      [
        group({
          parts: [
            { what: 'Block', shape: 'block', ring, from: 0, to: 2, look: 'wall', ...more },
            { what: 'Pane', shape: 'panes', line: [[0, 0], [3, 0]], panes: [[1, 2, 0.5, 1.5]], look: 'glass', ...more }, // prettier-ignore
            { what: 'Hedge', shape: 'block', ring, from: 0, to: 1, look: 'plant', ...more },
          ],
        }),
      ],
      0.4,
    ),
  )
  expect([...lines.keys()].sort()).toEqual(['buildings', 'openings'])
  expect(lines.get('buildings')).toHaveLength(12 * 6)
  expect(lines.get('openings')).toHaveLength(4 * 6)
})
