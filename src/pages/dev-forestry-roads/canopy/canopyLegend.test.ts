import { describe, expect, it } from 'vitest'
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import { planRasterAreas, boxArea } from '../planRasterAreas'
import { canopyLegendSection, canopySourceNote } from './canopyLegend'

describe('canopyLegendSection', () => {
  it('keys every drawn class at the layer opacity, with the imagery years', () => {
    const section = canopyLegendSection({ classes: CANOPY_HEIGHT_CLASSES, opacity: 0.6, imagery: '2016–2020' })
    expect(section.id).toBe('canopy-height')
    expect(section.entries.map((e) => e.label)).toEqual([
      '5–10 m',
      '10–15 m',
      '15–20 m',
      '20–25 m',
      '25–30 m',
      '30–35 m',
      '35–40 m',
      '40 m and over',
    ])
    expect(section.entries[0].color).toBe('rgba(255, 127, 127, 0.6)')
    expect(section.description).toBe('Meta CHM v2 · modelled, not measured · under 5 m clear · imagery 2016–2020')
    expect(
      canopyLegendSection({ classes: CANOPY_HEIGHT_CLASSES, opacity: 0.6, note: canopySourceNote('my:x', 'Block CHM') })
        .description,
    ).toBe('Block CHM · yours · under 5 m clear')
    expect(section.action).toBeUndefined()
  })
})

describe('planRasterAreas', () => {
  const square = (x: number): GeoJSON.Polygon => ({
    type: 'Polygon',
    coordinates: [
      [
        [x, 54],
        [x + 0.01, 54],
        [x + 0.01, 54.01],
        [x, 54],
      ],
    ],
  })
  it('offers blocks, map layer polygons and road corridors, and leaves image frames and lines out', () => {
    const groups = planRasterAreas(
      {
        context: [
          { id: 'b1', name: 'Block 1', kind: 'harvest', geometry: square(-122) },
          { id: 's1', name: 'Creek', kind: 'stream', geometry: { type: 'LineString', coordinates: [] } },
        ],
        reference: [
          { id: 'r1', name: 'WA009', geometry: square(-122.1) },
          { id: 'r2', name: 'Sheet', geometry: square(-122.2), sheet: {} as never },
        ],
        alignments: [
          { id: 'a1', name: 'Spur 1', points: [{ coordinate: [-122, 54] }] },
          { id: 'placeholder', name: '', points: [] },
        ] as never,
        designPlaceholderId: 'placeholder',
      },
      (id) =>
        id === 'a1'
          ? [
              [-122, 54],
              [-122.01, 54.01],
            ]
          : undefined,
    )
    expect(groups.map((g) => g.label)).toEqual(['Blocks', 'Map layer polygons', 'Road corridors (60 m each side)'])
    expect(groups[0].areas.map((a) => a.name)).toEqual(['Block 1'])
    expect(groups[1].areas.map((a) => a.name)).toEqual(['WA009'])
    expect(groups[2].areas[0]).toMatchObject({ name: 'Spur 1 corridor', shape: { type: 'Corridor', bufferM: 60 } })
    expect(groups[2].areas[0].shape.type === 'Corridor' && groups[2].areas[0].shape.line).toHaveLength(2)
  })

  it('makes a box a closed polygon', () => {
    const area = boxArea('view', 'Plan view', [-123, 53, -122, 54])
    expect(area.shape.type === 'Polygon' && area.shape.coordinates[0]).toHaveLength(5)
  })
})
