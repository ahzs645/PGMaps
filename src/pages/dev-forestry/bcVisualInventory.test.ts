import { describe, expect, it } from 'vitest'

import {
  buildHarvestQueryUrl,
  buildInventoryWfsUrl,
  VLI_WFS_LAYER,
  BC_VISUAL_LAYERS,
  buildInventoryQueryUrl,
  clampQueryBounds,
  parseSensitivityUnits,
  summariseUnits,
  unitsToGeoJson,
  vacRatingForCode,
  visualQualityClassForCode,
  type BcSensitivityUnit,
} from './bcVisualInventory'

const SQUARE: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.6, 53.7],
      [-122.5, 53.7],
      [-122.5, 53.8],
      [-122.6, 53.8],
      [-122.6, 53.7],
    ],
  ],
}

function feature(properties: Record<string, unknown>): GeoJSON.Feature {
  return { type: 'Feature', geometry: SQUARE, properties }
}

describe('code mapping', () => {
  it('maps every established objective code the service publishes', () => {
    // Distinct values in REC_EVQO_CODE province-wide.
    expect(visualQualityClassForCode('P')).toBe('preservation')
    expect(visualQualityClassForCode('R')).toBe('retention')
    expect(visualQualityClassForCode('PR')).toBe('partial-retention')
    expect(visualQualityClassForCode('M')).toBe('modification')
    expect(visualQualityClassForCode('MM')).toBe('maximum-modification')
  })

  it('maps every VAC code the service publishes', () => {
    expect(vacRatingForCode('L')).toBe('low')
    expect(vacRatingForCode('M')).toBe('medium')
    expect(vacRatingForCode('H')).toBe('high')
  })

  it('keeps the two meanings of "M" apart', () => {
    // M is modification as an objective but medium as an absorption rating;
    // reading one through the other's table would silently mislabel a landform.
    expect(visualQualityClassForCode('M')).toBe('modification')
    expect(vacRatingForCode('M')).toBe('medium')
  })

  it('tolerates padding and case, and refuses anything else', () => {
    expect(visualQualityClassForCode(' pr ')).toBe('partial-retention')
    expect(vacRatingForCode('h')).toBe('high')
    expect(visualQualityClassForCode('')).toBeNull()
    expect(visualQualityClassForCode(null)).toBeNull()
    expect(visualQualityClassForCode(7)).toBeNull()
    expect(vacRatingForCode('X')).toBeNull()
  })
})

describe('buildInventoryQueryUrl', () => {
  const bounds: [number, number, number, number] = [-122.9, 53.7, -122.2, 54.05]

  it('asks the sensitivity unit layer for GeoJSON over a bbox', () => {
    const url = new URL(buildInventoryQueryUrl(BC_VISUAL_LAYERS.sensitivityUnits, bounds))
    expect(url.pathname).toContain('/MapServer/6/query')
    expect(url.searchParams.get('geometry')).toBe('-122.9,53.7,-122.2,54.05')
    expect(url.searchParams.get('geometryType')).toBe('esriGeometryEnvelope')
    expect(url.searchParams.get('inSR')).toBe('4326')
    expect(url.searchParams.get('outSR')).toBe('4326')
    expect(url.searchParams.get('f')).toBe('geojson')
  })

  it('requests the fields the page reads', () => {
    const fields = new URL(buildInventoryQueryUrl(6, bounds)).searchParams.get('outFields') ?? ''
    for (const field of [
      'VLI_POLYGON_NO',
      'REC_EVQO_CODE',
      'REC_VAC_FINAL_VALUE_CODE',
      'REC_VSC_FINAL_VALUE_CODE',
      'SCENIC_AREA_IND',
    ]) {
      expect(fields).toContain(field)
    }
  })

  it('generalises geometry by default and can be asked not to', () => {
    // Full-resolution units are ~110 KB each; generalising is what makes a
    // live query viable at all.
    expect(new URL(buildInventoryQueryUrl(6, bounds)).searchParams.get('maxAllowableOffset')).toBeTruthy()
    expect(
      new URL(buildInventoryQueryUrl(6, bounds, { simplifyDegrees: 0 })).searchParams.get('maxAllowableOffset'),
    ).toBeNull()
  })
})

describe('buildHarvestQueryUrl', () => {
  it('reads cutblocks from the current BCGW service, never the stale whse copy', () => {
    const url = new URL(buildHarvestQueryUrl([-123.5, 52, -123.3, 52.15]))
    expect(url.pathname).toBe('/arcgis/rest/services/mpcm/bcgwpub/MapServer/543/query')
    expect(url.searchParams.get('outFields')).toContain('HARVEST_MID_YEAR_CALENDAR')
  })
})

describe('buildInventoryWfsUrl', () => {
  it('asks the complete WFS layer for a bbox, longitude first, in CQL', () => {
    const url = new URL(buildInventoryWfsUrl([-121.94, 53.92, -121.92, 53.935]))
    expect(url.searchParams.get('typeName')).toBe(VLI_WFS_LAYER)
    expect(url.searchParams.get('bbox')).toBeNull()
    expect(url.searchParams.get('CQL_FILTER')).toBe("BBOX(GEOMETRY,-121.94,53.92,-121.92,53.935,'EPSG:4326')")
    expect(url.searchParams.get('propertyName')?.split(',')).toEqual(
      expect.arrayContaining([
        'OBJECTID',
        'VLI_POLYGON_NO',
        'REC_EVQO_CODE',
        'REC_EVC_FINAL_VALUE_CODE',
        'VSU_NUMBER',
        'GEOMETRY',
      ]),
    )
  })

  it('keeps an over-wide view to the query cap', () => {
    const filter = new URL(buildInventoryWfsUrl([-130, 49, -115, 59])).searchParams.get('CQL_FILTER')!
    const [west, south, east, north] = filter.slice('BBOX(GEOMETRY,'.length).split(',').map(Number)
    expect(east - west).toBeCloseTo(1.5)
    expect(north - south).toBeCloseTo(1.5)
  })
})

describe('clampQueryBounds', () => {
  it('leaves a local view alone', () => {
    const local: [number, number, number, number] = [-122.9, 53.7, -122.2, 54.05]
    expect(clampQueryBounds(local)).toEqual(local)
  })

  it('shrinks a province-wide view around its centre', () => {
    const [minLng, minLat, maxLng, maxLat] = clampQueryBounds([-139, 48, -114, 60])
    expect(maxLng - minLng).toBeCloseTo(1.5, 10)
    expect(maxLat - minLat).toBeCloseTo(1.5, 10)
    // Still centred where the viewer was looking.
    expect((minLng + maxLng) / 2).toBeCloseTo(-126.5, 10)
    expect((minLat + maxLat) / 2).toBeCloseTo(54, 10)
  })
})

describe('parseSensitivityUnits', () => {
  it('reads the fields that decide what a block is held to', () => {
    const [unit] = parseSensitivityUnits({
      type: 'FeatureCollection',
      features: [
        feature({
          OBJECTID: 4211,
          VLI_POLYGON_NO: 1668,
          REC_EVQO_CODE: 'PR',
          REC_VAC_FINAL_VALUE_CODE: 'M',
          REC_VSC_FINAL_VALUE_CODE: '2',
          SCENIC_AREA_IND: 'Y',
          RATIONALE: 'Highway 16 corridor',
        }),
      ],
    })

    expect(unit.id).toBe('4211')
    expect(unit.polygonNumber).toBe('1668')
    expect(unit.name).toBe('VLI 1668')
    expect(unit.objectiveId).toBe('partial-retention')
    expect(unit.vac).toBe('medium')
    expect(unit.vsc).toBe('2')
    expect(unit.scenicArea).toBe(true)
    expect(unit.rationale).toBe('Highway 16 corridor')
  })

  it('leaves an unrated unit unrated rather than inventing a class', () => {
    // Most of the inventory near Prince George looks like this.
    const [unit] = parseSensitivityUnits({
      type: 'FeatureCollection',
      features: [feature({ VLI_POLYGON_NO: 1672, REC_VSC_FINAL_VALUE_CODE: 'W' })],
    })
    expect(unit.objectiveId).toBeNull()
    expect(unit.vac).toBeNull()
    expect(unit.scenicArea).toBe(false)
    expect(unit.rationale).toBeNull()
  })

  it('carries the recommended class separately from the established one', () => {
    const [unit] = parseSensitivityUnits({
      type: 'FeatureCollection',
      features: [feature({ VLI_POLYGON_NO: 9, REC_RVQC_CODE: 'R' })],
    })
    expect(unit.objectiveId).toBeNull()
    expect(unit.recommendedId).toBe('retention')
  })

  it('keys features by OBJECTID, since polygon numbers repeat province-wide', () => {
    // Six separate polygons carry VLI_POLYGON_NO 968; keying on it would make
    // them a single, un-selectable feature.
    const units = parseSensitivityUnits({
      type: 'FeatureCollection',
      features: [
        feature({ OBJECTID: 11, VLI_POLYGON_NO: 968, REC_EVQO_CODE: 'PR' }),
        feature({ OBJECTID: 22, VLI_POLYGON_NO: 968, REC_EVQO_CODE: 'M' }),
      ],
    })
    expect(units.map((unit) => unit.id)).toEqual(['11', '22'])
    expect(new Set(units.map((unit) => unit.polygonNumber)).size).toBe(1)
    expect(unitsToGeoJson(units).features.map((entry) => entry.id)).toEqual(['11', '22'])
  })

  it('falls back to a positional key when OBJECTID is absent', () => {
    const units = parseSensitivityUnits({
      type: 'FeatureCollection',
      features: [feature({ VLI_POLYGON_NO: 968 }), feature({ VLI_POLYGON_NO: 968 })],
    })
    expect(units.map((unit) => unit.id)).toEqual(['968-0', '968-1'])
  })

  it('drops features with no polygon or no identifier', () => {
    expect(
      parseSensitivityUnits({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { VLI_POLYGON_NO: 1 } },
          feature({}),
        ],
      }),
    ).toHaveLength(0)
  })

  it('returns nothing for a non-collection', () => {
    expect(parseSensitivityUnits(null)).toHaveLength(0)
    expect(parseSensitivityUnits({ error: { message: 'bad' } })).toHaveLength(0)
  })
})

describe('summariseUnits and unitsToGeoJson', () => {
  const units: BcSensitivityUnit[] = parseSensitivityUnits({
    type: 'FeatureCollection',
    features: [
      feature({ VLI_POLYGON_NO: 1, REC_EVQO_CODE: 'PR', REC_VAC_FINAL_VALUE_CODE: 'M', SCENIC_AREA_IND: 'Y' }),
      feature({ VLI_POLYGON_NO: 2, REC_EVQO_CODE: 'M', SCENIC_AREA_IND: 'Y' }),
      feature({ VLI_POLYGON_NO: 3 }),
    ],
  })

  it('counts how much of the inventory is actually rated', () => {
    expect(summariseUnits(units)).toEqual({ total: 3, withObjective: 2, withVac: 1, scenicAreas: 2 })
  })

  it('flags rated units so the map can draw the unrated ones back', () => {
    const collection = unitsToGeoJson(units)
    expect(collection.features).toHaveLength(3)
    expect(collection.features.map((entry) => entry.properties?.rated)).toEqual([1, 1, 0])
    expect(collection.features[0].properties?.vac).toBe('medium')
    expect(collection.features[2].properties?.objectiveId).toBe('')
  })
})

describe('parseSensitivityUnits: VSU number', () => {
  const square = {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  }
  const unit = (VSU_NUMBER: unknown) =>
    parseSensitivityUnits({
      features: [{ geometry: square, properties: { OBJECTID: 1, VLI_POLYGON_NO: '1529', VSU_NUMBER } }],
    })[0]

  it('reads 0 as no VSU, so the unit is known by its VLI polygon number', () => {
    expect(unit(0).vsuNumber).toBeNull()
    expect(unit('0').vsuNumber).toBeNull()
    expect(unit(27).vsuNumber).toBe('27')
    expect(unit(null).vsuNumber).toBeNull()
  })
})
