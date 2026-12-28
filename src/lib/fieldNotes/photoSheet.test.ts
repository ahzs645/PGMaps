import { describe, expect, it } from 'vitest'
import { readFieldPreview } from './scene'
import { emptyPhotoEdits, photoHits, readPhotoSheet, pickPhotoLine } from './photoSheet'
import { canFill, styleFor, stylePhoto } from './photoStyles'
import { mark } from './markup'
import { photoLineOpacity } from './photoLines'
const input = {
  format: 'pgmaps-photo-layers',
  version: 1,
  width: 200,
  height: 150,
  image: 'data:image/jpeg;base64,/9j/2Q==',
  layers: [
    {
      label: 'Road',
      color: '#334455',
      width: 2,
      runs: [
        [
          [0, 10, 500],
          [60, 10, 1500],
        ],
        [
          [140, 10, 2000],
          [200, 10, 3000],
        ],
      ],
    },
  ],
}
describe('local projected photo layers', () => {
  it('keeps the visible parts separate across an export, skips hidden layers and interpolates range', () => {
    const sheet = readPhotoSheet(input)
    expect(readFieldPreview(JSON.stringify(sheet))).toEqual(sheet)
    expect(pickPhotoLine(sheet.layers, new Set(), 30, 12, 4)).toMatchObject({ layer: 0, x: 30, y: 10, range: 1000 })
    expect(pickPhotoLine(sheet.layers, new Set(), 100, 10, 4)).toBeNull()
    expect(pickPhotoLine(sheet.layers, new Set([0]), 30, 10, 4)).toBeNull()
  })
  it('reads embedded JPEG checks only and rejects malformed strokes', () => {
    expect(() => readPhotoSheet({ ...input, image: 'https://example.org/p.jpg' })).toThrow()
    expect(() => readPhotoSheet({ ...input, version: 2 })).toThrow()
    expect(() =>
      readPhotoSheet({
        ...input,
        layers: [
          {
            ...input.layers[0],
            runs: [
              [
                [0, 0, NaN],
                [1, 1, 1],
              ],
            ],
          },
        ],
      }),
    ).toThrow()
  })
  it('keeps near lines clear and dims distant ones without losing them', () => {
    expect(photoLineOpacity(1000)).toBe(1)
    expect(photoLineOpacity(3500)).toBe(0.5)
    expect(photoLineOpacity(12000)).toBeCloseTo(0.12)
  })
})
const mask = {
  width: 4,
  height: 3,
  spans: [
    [1, 0, 1, 7],
    [1, 2, 4, 9],
  ],
}
const wetland = { ...input.layers[0], label: 'Wetland', owners: [7, 7], mask }
const enriched = { ...input, layers: [wetland, input.layers[0]] }
describe('editable photo layers', () => {
  it('selects through overlapping outlines, unifies interrupted strokes and respects visible gaps', () => {
    const { layers, width, height } = readPhotoSheet(enriched)
    const hits = (x: number, y: number, hidden: number[] = []) =>
      photoHits(layers, new Set(hidden), x, y, 3, width, height)
    expect(hits(25, 10).map((h) => [h.layer, h.feature])).toEqual([
      [1, 0],
      [0, 7],
    ])
    expect(hits(145, 10, [1])).toMatchObject([{ layer: 0, feature: 7 }])
    expect(hits(25, 70)).toMatchObject([{ layer: 0, feature: 7, range: null }])
    expect(hits(65, 70)).toEqual([])
    expect(hits(100, 70)).toMatchObject([{ layer: 0, feature: 9 }])
    expect(hits(100, 70, [0])).toEqual([])
  })
  it('retains local overrides, hidden layers and markup on reopen, with reset to layer defaults', () => {
    const layer = { layer: 0 },
      feature = { ...layer, feature: 9 }
    const edited = stylePhoto(stylePhoto(emptyPhotoEdits(), feature, { color: '#0088cc' }), layer, {
      color: '#dd1166',
      fill: 0.5,
    })
    edited.hidden = [1]
    edited.ink = [
      mark('Arrow', '#123456', '', [
        [0, 0],
        [0.4, 0.4],
      ]),
      mark('Text', '#00ddcc', 'A pond', [[0.5, 0.5]]),
    ]
    const sheet = readPhotoSheet(JSON.parse(JSON.stringify({ ...enriched, edits: edited })))
    expect(sheet.edits).toEqual(edited)
    expect(styleFor(sheet, sheet.edits!, feature)).toEqual({ color: '#0088cc', fill: 0.5 })
    expect(styleFor(sheet, stylePhoto(edited, feature), feature)).toEqual({ color: '#dd1166', fill: 0.5 })
    expect(canFill(sheet, feature)).toBe(true)
    expect(canFill(sheet, { layer: 1 })).toBe(false)
    expect(canFill(readPhotoSheet(input), layer)).toBe(false)
  })
  it('rejects broken spans, mismatched owners and invalid edits', () => {
    for (const spans of [
      [
        [0, 0, 3, 7],
        [0, 2, 4, 7],
      ],
      [[3, 0, 1, 7]],
      [[0, 0, 5, 7]],
      [[0, 1, 1, 7]],
      [[0, -1, 2, 7]],
    ]) {
      expect(() => readPhotoSheet({ ...input, layers: [{ ...wetland, mask: { ...mask, spans } }] })).toThrow()
    }
    expect(() => readPhotoSheet({ ...input, layers: [{ ...wetland, owners: [1] }] })).toThrow()
    for (const change of [
      { hidden: [2] },
      { ink: [{ kind: 'sketch', points: [[5, 0.5]] }] },
      ...[
        { layer: 1, fill: 0.3 },
        { layer: 0, color: 'bad' },
        { layer: 0, feature: 88, fill: 1 },
        { layer: 0, fill: 1.1 },
      ].map((style) => ({ styles: [style] })),
    ]) {
      expect(() => readPhotoSheet({ ...enriched, edits: { ...emptyPhotoEdits(), ...change } })).toThrow()
    }
  })
})
