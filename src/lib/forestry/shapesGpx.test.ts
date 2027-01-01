import { describe, expect, it } from 'vitest'
import { readGpx } from '@/lib/fieldNotes/gpx'
import { shapesGpx } from './shapesGpx'

const ring = (x: number, y: number, size: number) => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y],
]

describe('blocks and roads as GPX', () => {
  it('reads back as one closed segment a ring and one segment a road', () => {
    const file = shapesGpx(
      [
        {
          name: 'A & B <1>',
          note: '12.3 ha',
          geometry: { type: 'Polygon', coordinates: [ring(-122, 54, 0.01), ring(-121.995, 54.002, 0.001)] },
        },
        {
          name: 'Two parts',
          geometry: { type: 'MultiPolygon', coordinates: [[ring(-122.1, 54, 0.01)], [ring(-122.2, 54, 0.01)]] },
        },
        { name: 'Spur', geometry: { type: 'LineString', coordinates: ring(-122, 54, 0.01).slice(0, 2) } },
      ],
      'Plan',
    )
    let id = 0
    const notes = readGpx(file, () => String(id++), '2026-01-01T00:00:00Z')
    expect(notes.map((n) => [n.title, n.points.length])).toEqual([
      ['A & B <1>', 4],
      ['A & B <1>', 4],
      ['Two parts', 4],
      ['Two parts', 4],
      ['Spur', 2],
    ])
    expect(notes[0].points[0]).toEqual(notes[0].points.at(-1))
    expect(notes[0].note).toBe('12.3 ha')
  })

  it('says so when there is nothing to save', () => {
    expect(() => shapesGpx([], 'Plan')).toThrow('no boundary or road')
  })
})
