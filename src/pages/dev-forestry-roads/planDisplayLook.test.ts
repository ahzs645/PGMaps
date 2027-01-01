import { describe, expect, it } from 'vitest'
import { drawnLook, lookProperties, lookSymbol, mapLookProperties, withMapLooks } from './planDisplayLook'
import { buildPlanLegend } from './planLegendModel'

const line = (properties: Record<string, unknown>, latitude = 53.9): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.8, latitude],
      [-122.8, latitude + 0.001],
    ],
  },
  properties,
})
const square: GeoJSON.Geometry = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.8, 53.9],
      [-122.799, 53.9],
      [-122.799, 53.901],
      [-122.8, 53.9],
    ],
  ],
}

describe('plan display looks beyond colour and width', () => {
  it('keeps what each kind of component draws and nothing else', () => {
    const look = {
      color: '#112233',
      width: 2,
      widthM: 6,
      marker: 'tick' as const,
      pattern: 'diagonal' as const,
      patternColor: '#445566',
      opacity: 0.4,
    }
    expect(drawnLook(look, 'line')).toEqual({ color: '#112233', width: 2, widthM: 6, marker: 'tick', opacity: 0.4 })
    expect(drawnLook(look, 'area')).toEqual({
      color: '#112233',
      pattern: 'diagonal',
      patternColor: '#445566',
      opacity: 0.4,
    })
    expect(drawnLook(look, 'plain')).toEqual({ color: '#112233', width: 2, opacity: 0.4 })
    // A solid "pattern" is no pattern, and a hatch colour without a pattern is not kept.
    expect(drawnLook({ pattern: 'solid', patternColor: '#000000' }, 'area')).toEqual({})
  })

  it('adds no property for a look that sets none, so PGMaps default draws as before', () => {
    expect(lookProperties({ color: '#000000', width: 1 }, 'line')).toEqual({})
    expect(lookProperties({ color: '#000000', opacity: 0.5 }, 'area')).toEqual({})
    expect(lookSymbol({ color: '#000000', legendShape: 'line', widthPt: 1 })).toBeNull()
    expect(withMapLooks([line({ color: '#000000' })], {}, new Map()).features[0].properties).toEqual({
      color: '#000000',
    })
  })

  it('divides a width on the ground by cos(latitude) for the map', () => {
    const at = (latitude: number) =>
      mapLookProperties({ widthM: 10, legendShape: 'line' }, line({}, latitude).geometry).properties.lineWidthM
    expect(at(0)).toBeCloseTo(10)
    expect(at(60)).toBeCloseTo(20)
  })

  it('names a coloured pattern tile, or an SDF hatch with its colour where the screen takes one', () => {
    const properties = { legendShape: 'area', color: '#445566', opacity: 0.3, areaPattern: 'diagonal' }
    const tile = mapLookProperties(properties, square, { sdf: false })
    expect(tile.properties.pattern).toMatch(/^sheet-pattern-/)
    expect(tile.symbol?.kind).toBe('area')
    const sdf = mapLookProperties(properties, square, { sdf: true })
    expect(sdf.properties.sdfPattern).toMatch(/^sheet-sdf-/)
    expect(sdf.properties.sdfColor).toBe('#445566')
    expect(sdf.properties.pattern).toBeUndefined()
    // Dots are not one-colour hatches: they stay a coloured tile.
    expect(mapLookProperties({ ...properties, areaPattern: 'dots' }, square, { sdf: true }).properties.pattern).toMatch(
      /^sheet-pattern-/,
    )
  })

  it('places marks as a feature of their own along the whole line, once', () => {
    const symbols = new Map()
    const result = withMapLooks(
      [line({ color: '#112233', legendShape: 'line', widthPt: 1, markKind: 'arrow', sortKey: -2 })],
      {},
      symbols,
    )
    expect(result.features[0].properties?.lineMarker).toBeUndefined()
    expect(result.marks).toHaveLength(1)
    expect(result.marks[0].properties).toMatchObject({ role: 'marks', sortKey: -2 })
    expect(symbols.has(result.marks[0].properties!.lineMarker)).toBe(true)
    expect(withMapLooks(result.features, {}, new Map(), { marks: false }).marks).toEqual([])
  })

  it('keys a hatched or marked look in the legend as its own symbol, never its marks feature', () => {
    const empty = { type: 'FeatureCollection' as const, features: [] }
    const legend = buildPlanLegend({
      sources: {
        roads: empty,
        context: empty,
        corridor: empty,
        formation: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: square,
              properties: { color: '#445566', legendShape: 'area', areaPattern: 'grid', opacity: 0.3 },
            },
          ],
        },
        edges: empty,
        ditches: empty,
        structures: empty,
        cable: empty,
        draft: empty,
        section: empty,
        ticks: empty,
        display: {
          type: 'FeatureCollection',
          features: [line({ role: 'marks', lineMarker: 'x', legendLabel: 'Edges', color: '#000000' })],
        },
      },
      showEarthwork: true,
      alignments: [],
      maxGradePercent: 12,
      terrainOnly: false,
    } as unknown as Parameters<typeof buildPlanLegend>[0])
    const entries = legend.flatMap((section) => section.entries)
    expect(entries.find((e) => e.label === 'Formation surface')?.sheetSymbol?.kind).toBe('area')
    expect(entries.some((e) => e.label === 'Edges')).toBe(false)
  })
})
