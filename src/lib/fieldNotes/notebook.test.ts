import { describe, it, expect } from 'vitest'
import { readNotes, serializeNotes, mergeNotes, noteBounds, photoData, validGeometry, type FieldNote } from './notebook'

const image = photoData('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg==')
const base: FieldNote = {
  kind: 'point',
  points: [[1, 2]],
  id: 'sample',
  source: 'gps',
  accuracyM: 1.25,
  at: '2026-12-10T16:10:00.000Z',
  note: 'Creek 🌲',
  category: 'Water',
  title: 'Near bridge',
  image,
  caption: 'View east',
  ink: [
    [
      [0, 1],
      [1, 0],
    ],
  ],
}
const lines: FieldNote = {
  kind: 'line',
  id: 'test-1',
  at: base.at,
  note: 'Road',
  points: [
    [1, 2],
    [1, 3],
  ],
}
const polygon: FieldNote = { ...lines, id: 'area', kind: 'polygon', points: [...lines.points, [2, 3]] }

describe('PGMaps field GeoJSON', () => {
  it('keeps edits, normalized markup, coordinates and dates through both directions', () => {
    const notes = [base, lines, polygon, { ...lines, kind: 'track' as const, id: 'test-2' }]
    const text = serializeNotes(notes)
    const f = JSON.parse(text).features
    expect(f[2].geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [1, 2],
          [1, 3],
          [2, 3],
          [1, 2],
        ],
      ],
    })
    expect(readNotes(text)).toEqual(notes)
    expect(noteBounds(notes)).toEqual([1, 2, 2, 3])
    expect(mergeNotes(notes, [{ ...lines, note: 'Ridge' }])).toEqual([
      { ...lines, note: 'Ridge' },
      base,
      polygon,
      notes[3],
    ])
  })
  it('rejects duplicate ids, malformed shapes, external images and invalid ink', () => {
    expect(() => serializeNotes([base, base])).toThrow()
    for (const change of [
      { id: '../a' },
      { points: [[1, 100]] },
      { kind: 'line' },
      { ink: [[[1, 1.1]]] },
      { ink: [[[0, 0, 0]]] },
      { image: 'https://example.org/a.jpg' },
      { image: 'data:image/svg+xml;base64,aaaa' },
      { note: 'x'.repeat(2001) },
      { image: undefined },
      { category: 'made up' },
    ]) {
      const doc = JSON.parse(serializeNotes([base]))
      Object.assign(doc.features[0].properties, change)
      if (change.id) doc.features[0].id = change.id
      if (change.points) doc.features[0].geometry.coordinates = change.points[0]
      expect(() => readNotes(JSON.stringify(doc))).toThrow()
    }
    expect(() => readNotes('{"type":"FeatureCollection","features":[]}')).toThrow()
    expect(
      validGeometry({
        kind: 'line',
        points: [
          [0, 0],
          [0, 0],
        ],
      }),
    ).toBe(false)
    expect(
      validGeometry({
        kind: 'polygon',
        points: [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
      }),
    ).toBe(false)
  })
  it('does not silently close an open ring or drop holes from an imported file', () => {
    const doc = JSON.parse(serializeNotes([polygon]))
    const rings = doc.features[0].geometry.coordinates
    rings.push(rings[0])
    expect(() => readNotes(JSON.stringify(doc))).toThrow()
    rings.pop()
    rings[0].pop()
    expect(() => readNotes(JSON.stringify(doc))).toThrow()
  })
})
