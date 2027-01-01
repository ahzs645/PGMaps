import { describe, expect, it } from 'vitest'

import {
  CELL_SITE_BAND_COLORS,
  cellSiteId,
  cellSitePieData,
  cellSiteTooltipRows,
  countSitesByGroup,
  selectCellSites,
  operatorGroupId,
  visibleGroupsAtSite,
  type CellSiteCollection,
  type CellSiteFeature,
  type CellSiteProperties,
} from './cellSites'

function site(operators: string[], extra: Partial<CellSiteProperties> = {}): CellSiteProperties {
  return {
    province: 'BC',
    location: null,
    siteTypes: ['O'],
    structureTypes: ['T'],
    heightM: null,
    lastChanged: null,
    operators,
    technologies: ['LTE'],
    bands: ['PCS'],
    records: operators.length,
    byOperator: Object.fromEntries(operators.map((operator) => [operator, { technologies: ['LTE'], bands: ['PCS'] }])),
    ...extra,
  }
}

const collection: CellSiteCollection = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.7, 53.9] }, properties: site(['TELUS', 'Bell']) },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.8, 53.9] },
      properties: site(['Railway Association of Canada']),
    },
  ],
}

describe('ISED cell sites', () => {
  it('folds licensees outside the named brands into Other', () => {
    expect(operatorGroupId('Rogers')).toBe('Rogers')
    expect(operatorGroupId('SSI Micro Ltd.')).toBe('other')
  })

  it('colours a shared mast by draw priority, not by the order operators are listed', () => {
    const groups = visibleGroupsAtSite(collection.features[0].properties, new Set(['TELUS', 'Bell']))
    expect(groups.map((group) => group.id)).toEqual(['Bell', 'TELUS'])
  })

  it('keeps a site while any of its operators is visible', () => {
    expect(selectCellSites(collection, new Set(['Bell', 'TELUS'])).counts).toEqual(
      new Map([
        ['Bell', 1],
        ['TELUS', 1],
      ]),
    )
    expect(selectCellSites(collection, new Set(['TELUS'])).sites).toHaveLength(1)
    expect(selectCellSites(collection, new Set(['other'])).sites).toHaveLength(1)
    expect(selectCellSites(collection, new Set(['Rogers'])).sites).toHaveLength(0)
    expect(selectCellSites(null, new Set(['Bell'])).sites).toEqual([])
  })

  it('gives a shared mast one site count and a wedge per visible operator', () => {
    const pie = cellSitePieData(collection.features, new Set(['Bell', 'TELUS', 'other']))
    const bands = (index: number) => pie.features[index].properties?.bandCounts as number[]
    expect(pie.features[0].properties).toMatchObject({ siteIndex: 0, count: 1, color: CELL_SITE_BAND_COLORS[0] })
    expect(bands(0).slice(0, 2)).toEqual([1, 1])
    expect(bands(0).reduce((a, b) => a + b, 0)).toBe(2)
    expect(bands(1).at(-1)).toBe(1)
    expect(CELL_SITE_BAND_COLORS[0]).toBe('#0054a6')
  })

  it('drops the wedge of a hidden operator', () => {
    const pie = cellSitePieData(collection.features.slice(0, 1), new Set(['TELUS']))
    expect(pie.features[0].properties?.bandCounts).toEqual([0, 1, 0, 0, 0, 0, 0, 0])
    expect(pie.features[0].properties?.color).toBe(CELL_SITE_BAND_COLORS[1])
  })

  it('sums manifest site counts into groups', () => {
    const counts = countSitesByGroup({
      operators: { Bell: 10, 'SSI Micro Ltd.': 2, 'Railway Association of Canada': 3 },
    })
    expect(counts.get('Bell')).toBe(10)
    expect(counts.get('other')).toBe(5)
  })

  it('describes structure and site type in words where the code is known', () => {
    const rows = Object.fromEntries(
      cellSiteTooltipRows(site(['Bell'], { structureTypes: ['R', 'S'], heightM: 12, siteTypes: ['I'] })),
    )
    expect(rows.Structure).toBe('Rooftop / S · 12 m')
    expect(rows.Site).toBe('Indoor')
    expect(rows.Bell).toBe('LTE · PCS')
  })
})

describe('cellSiteId', () => {
  const feature = (coordinates: [number, number], properties: CellSiteProperties): CellSiteFeature => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates },
    properties,
  })

  it('reads only the site, so it survives filtering and reordering', () => {
    const first = feature([-122.75, 53.91], site(['Bell', 'TELUS'], { location: 'Tower Rd' }))
    expect(cellSiteId(first)).toBe('-122.75,53.91|Bell+TELUS|Tower Rd')
    expect(cellSiteId({ ...first })).toBe(cellSiteId(first))
  })

  it('tells apart two operators on separate sites at one position', () => {
    const position: [number, number] = [-122.75, 53.91]
    expect(cellSiteId(feature(position, site(['Bell'])))).not.toBe(cellSiteId(feature(position, site(['Rogers']))))
  })
})
