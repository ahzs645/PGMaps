import { describe, expect, it } from 'vitest'

import { planLegendSections, type PlanLegendInput } from './planLegendSections'

const nothing: PlanLegendInput = {
  blocks: { count: 0, customColors: false },
  landform: false,
  existingOpenings: false,
  road: null,
  run: false,
  reverseRoads: false,
  sensitivityUnits: [],
  terrainCandidates: [],
  otherRidgeLayers: false,
  landformClues: false,
  inventory: null,
  masks: [],
  evqo: [],
}

const ids = (input: PlanLegendInput) =>
  planLegendSections(input).map((section) => [section.id, section.rows.map((row) => row.id)])

describe('planLegendSections', () => {
  it('lists nothing while the plan draws nothing', () => {
    expect(planLegendSections(nothing)).toEqual([])
  })

  it('lists a row only for what the plan draws, in the legend’s order', () => {
    expect(
      ids({
        ...nothing,
        blocks: { count: 2, customColors: false },
        landform: true,
        road: 'corridor',
        run: true,
        sensitivityUnits: [null, 'partial-retention'],
        evqo: ['M', 'PR'],
        masks: ['retained'],
      }),
    ).toEqual([
      ['proposal', ['block', 'landform', 'mask:retained']],
      ['road', ['road', 'samples:visible', 'samples:hidden', 'samples:unknown', 'viewpoint', 'exposure']],
      ['inventory', ['unit:partial-retention', 'unit:none']],
      ['evqo', ['evqo:PR', 'evqo:M']],
    ])
  })

  it('names the road section by whether a run is drawn, and grades a road the reverse search drew', () => {
    const [road] = planLegendSections({ ...nothing, road: 'spot', reverseRoads: true })
    expect(road).toMatchObject({ id: 'road', title: 'Road' })
    expect(road.rows.map((row) => [row.id, row.label, row.swatch.kind])).toEqual([
      ['road', 'Viewpoint', 'dot'],
      ['exposure', 'Share of the block in view', 'ramp'],
    ])
    expect(planLegendSections({ ...nothing, run: true })[0].title).toBe('Seen from the road')
  })

  it('keeps the own photo’s rows and their note from photoLegendRows', () => {
    const photo = planLegendSections({
      ...nothing,
      photo: { drape: true, footprint: false, cameras: 2, track: false, pairs: false },
    })
    expect(photo).toEqual([
      {
        id: 'photo',
        title: 'Own photo',
        rows: [
          expect.objectContaining({ id: 'photo:drape', note: expect.stringContaining('terrain only') }),
          expect.objectContaining({ id: 'photo:camera', label: 'Photo cameras · their views' }),
        ],
      },
    ])
  })
})
