import { describe, expect, it } from 'vitest'
import { areaPatternId, areaSdfPatternId, lineMarkerId, mapSymbolImages, symbolImages } from '@/lib/mapSheet/mapSymbols'
import { areaSdfHatchColor } from '@/lib/mapSheet/symbolRaster'
import { CONSTRAINT_AREA, RIPARIAN_SCREEN, ROAD_DEACTIVATION } from '@/lib/forestry/blockSheet/styles'
import { buildPlanLegend, type PlanLegendSources } from './planLegendModel'
import {
  contextSheetKey,
  DARK_PLAN_INK,
  darkPlanSymbol,
  PLAN_SHEET_LAYER_IDS,
  PLAN_SHEET_ROAD_HIT_LAYER_IDS,
  PLAN_SHEET_SYMBOLS,
  planSheetLayers,
  planSheetLayerSet,
  planSheetSymbolSet,
  riparianSheetKey,
  sheetProperties,
} from './planSheetSymbols'
import { createDemoProject } from './terrain'
import type { ContextFeature } from './types'

const road = (patch: Partial<ContextFeature> = {}): ContextFeature => ({
  id: 'r',
  name: 'Road',
  kind: 'existing-road',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.7, 53.9],
      [-122.71, 53.91],
    ],
  },
  ...patch,
})
const evidence = {
  source: 'user' as const,
  condition: 'unknown' as const,
  conditionBasis: 'unreviewed' as const,
  reuseAllowed: false,
}

describe('road tool context with block sheet symbols', () => {
  it('classes each context feature as the block sheet does', () => {
    expect(contextSheetKey(road())).toBe('existingRoad')
    expect(contextSheetKey(road({ roadEvidence: { ...evidence, roadClass: 'fsr' } }))).toBe('fsr')
    expect(contextSheetKey({ ...road(), kind: 'avoid' })).toBe('constraint')
    expect(contextSheetKey({ ...road(), kind: 'harvest' })).toBe('otherBlock')
    expect(contextSheetKey({ ...road(), kind: 'stream' })).toBe('stream')
    expect(
      contextSheetKey({
        ...road(),
        kind: 'stream',
        streamAssessment: {
          channelWidthM: null,
          fish: 'unresolved',
          communityWatershed: 'unresolved',
          importedClass: ' ncd ',
        },
      }),
    ).toBe('ncd')
    expect(riparianSheetKey('reserve')).toBe('riparianReserve')
    expect(riparianSheetKey('uncertain')).toBe('riparianManagement')
    const deactivated = road({
      roadEvidence: { ...evidence, deactivation: { status: 'deactivated' } as never },
    })
    expect(sheetProperties(deactivated)).toEqual({ sheetKey: 'existingRoad', sheetDeactivated: true })
  })

  it('draws hatched areas with a pattern and repeated markers with line-placed symbols', () => {
    const layers = planSheetLayers('road-context')
    // Without `sdf` (a screen of pixel ratio 1) the hatch is the coloured tile with the fill in it.
    expect(layers.find((layer) => layer.id === 'road-sheet-constraint-pattern')).toMatchObject({
      type: 'fill',
      paint: { 'fill-pattern': areaPatternId(CONSTRAINT_AREA) },
    })
    // With it, a one-colour hatch is an SDF pattern coloured by the layer, the fill on a layer of its own.
    const sdfLayers = planSheetLayers('road-context', undefined, false, { sdf: true })
    const constraint = sdfLayers.find((layer) => layer.id === 'road-sheet-constraint-pattern')!
    expect(sdfLayers.some((layer) => layer.id === 'road-sheet-constraint-fill')).toBe(!!CONSTRAINT_AREA.fill)
    const sdf = areaSdfHatchColor(CONSTRAINT_AREA)!
    expect(constraint).toMatchObject({
      type: 'fill',
      paint: {
        'fill-pattern': areaSdfPatternId(CONSTRAINT_AREA),
        'fill-color': sdf.color,
        'fill-opacity': sdf.opacity,
      },
    })
    expect(mapSymbolImages(CONSTRAINT_AREA, 2, { sdf: true })[0]).toMatchObject({
      id: areaSdfPatternId(CONSTRAINT_AREA),
      sdf: true,
      pixelRatio: 2,
    })
    // Without the option the map still gets the coloured tile.
    expect(symbolImages(CONSTRAINT_AREA, 2)[0].id).toBe(areaPatternId(CONSTRAINT_AREA))
    expect(layers.find((layer) => layer.id === 'road-sheet-riparianManagement-pattern')).toBeDefined()
    const crosses = layers.find((layer) => layer.id === 'road-sheet-deactivated-marker-0')!
    expect(crosses).toMatchObject({
      type: 'symbol',
      layout: { 'symbol-placement': 'line', 'icon-image': lineMarkerId(ROAD_DEACTIVATION.markers![0]) },
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'sheetDeactivated'], true]],
    })
    const fsr = layers.filter((layer) => layer.id.startsWith('road-sheet-fsr-'))
    expect(fsr.map((layer) => layer.type)).toEqual(['line', 'line'])
    expect(new Set(PLAN_SHEET_LAYER_IDS).size).toBe(PLAN_SHEET_LAYER_IDS.length)
    for (const id of PLAN_SHEET_ROAD_HIT_LAYER_IDS) expect(PLAN_SHEET_LAYER_IDS).toContain(id)
  })

  it('draws a saved style in place of the sheet symbol it was chosen for, and leaves the rest alone', () => {
    const creek = { kind: 'line' as const, label: 'Office creek', layers: [{ color: '#0044aa', width: 1.4 }] }
    // A point style cannot draw a road, and a culvert is not a plan sheet key: both are left out.
    const dot = { kind: 'point' as const, label: 'Dot', icon: 'dot' as const, size: 3, color: '#000000' }
    const set = planSheetLayerSet('road-context', { stream: creek, fsr: dot, culvert: creek } as never)
    expect(set.symbols.stream).toBe(creek)
    expect(set.symbols.fsr).toBe(PLAN_SHEET_SYMBOLS.fsr)
    expect(set.wholeDeactivated).toBe(false)
    expect(set.layers.find((layer) => layer.id === 'road-sheet-stream-0')).toMatchObject({
      type: 'line',
      paint: { 'line-color': '#0044aa' },
    })
    // Without a style the set is the sheet's own, layer for layer.
    const own = planSheetLayerSet('road-context')
    expect(own.layers).toEqual(planSheetLayers('road-context'))
    expect(own.ids).toEqual(PLAN_SHEET_LAYER_IDS)
    expect(own.roadHitIds).toEqual(PLAN_SHEET_ROAD_HIT_LAYER_IDS)
    expect(planSheetSymbolSet().symbols).toEqual(PLAN_SHEET_SYMBOLS)
  })

  it('draws a deactivated road with its saved style alone, on the map, in a click and in the legend', () => {
    const closed = { kind: 'line' as const, label: 'Closed road', layers: [{ color: '#654321', width: 2 }] }
    const set = planSheetLayerSet('road-context', { deactivated: closed })
    expect(set.wholeDeactivated).toBe(true)
    const not = ['!', ['==', ['get', 'sheetDeactivated'], true]]
    for (const key of ['fsr', 'existingRoad'])
      expect(set.layers.find((layer) => layer.id === `road-sheet-${key}-0`)).toMatchObject({
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['all', ['==', ['get', 'sheetKey'], key], not]],
      })
    expect(set.roadHitIds).toEqual([...PLAN_SHEET_ROAD_HIT_LAYER_IDS, 'road-sheet-deactivated-0'])
    const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const entries = buildPlanLegend({
      sources: {
        roads: empty,
        corridor: empty,
        formation: empty,
        edges: empty,
        ditches: empty,
        cable: empty,
        structures: empty,
        draft: empty,
        section: empty,
        ticks: empty,
        context: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: road().geometry,
              properties: { kind: 'existing-road', sheetKey: 'existingRoad', sheetDeactivated: true },
            },
          ],
        },
      },
      alignments: createDemoProject().alignments,
      maxGradePercent: 12,
      terrainOnly: false,
      showEarthwork: true,
      sheetSymbols: true,
      sheetSymbolSet: set,
    }).find((section) => section.id === 'context')!.entries
    expect(entries.map((entry) => entry.sheetSymbol)).toEqual([closed])
  })

  it('lists the sheet symbols in the legend only for what is drawn, and only while they are on', () => {
    const feature = (geometry: GeoJSON.Geometry, properties: Record<string, unknown>): GeoJSON.Feature => ({
      type: 'Feature',
      geometry,
      properties,
    })
    const polygon: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-122.7, 53.9],
          [-122.71, 53.91],
          [-122.71, 53.9],
          [-122.7, 53.9],
        ],
      ],
    }
    const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const sources: PlanLegendSources = {
      roads: empty,
      corridor: empty,
      formation: empty,
      edges: empty,
      ditches: empty,
      cable: empty,
      structures: empty,
      draft: empty,
      section: empty,
      ticks: empty,
      context: {
        type: 'FeatureCollection',
        features: [
          feature(polygon, { kind: 'stream', riparianBand: 'reserve', sheetKey: 'riparianReserve' }),
          feature(road().geometry, { kind: 'existing-road', sheetKey: 'existingRoad', sheetDeactivated: true }),
        ],
      },
    }
    const build = (sheetSymbols: boolean) =>
      buildPlanLegend({
        sources,
        alignments: createDemoProject().alignments,
        maxGradePercent: 12,
        terrainOnly: false,
        showEarthwork: true,
        sheetSymbols,
      }).find((section) => section.id === 'context')!.entries
    const on = build(true)
    expect(on.map((entry) => entry.sheetSymbol)).toEqual([
      RIPARIAN_SCREEN.reserve,
      PLAN_SHEET_SYMBOLS.existingRoad,
      ROAD_DEACTIVATION,
    ])
    expect(on[0].label).toBe('Riparian reserve zone (screen)')
    expect(build(false).every((entry) => !entry.sheetSymbol)).toBe(true)
  })
})

describe('the dark plan', () => {
  it("draws the sheets' black ink light and their white ink dark, every other colour as printed", () => {
    const fsr = darkPlanSymbol(PLAN_SHEET_SYMBOLS.fsr)
    expect(fsr.kind === 'line' && fsr.layers.map((layer) => layer.color)).toEqual([
      DARK_PLAN_INK.black,
      DARK_PLAN_INK.white,
    ])
    const block = darkPlanSymbol(PLAN_SHEET_SYMBOLS.otherBlock)
    expect(block.kind === 'area' && block.outline[0].color).toBe(DARK_PLAN_INK.black)
    expect(darkPlanSymbol(PLAN_SHEET_SYMBOLS.stream)).toEqual(PLAN_SHEET_SYMBOLS.stream)
    expect(darkPlanSymbol(CONSTRAINT_AREA)).toEqual(CONSTRAINT_AREA)
    // The printed symbol is untouched.
    expect(PLAN_SHEET_SYMBOLS.otherBlock.kind === 'area' && PLAN_SHEET_SYMBOLS.otherBlock.outline[0].color).toBe(
      '#000000',
    )
  })
  it('keeps the layer ids and the deactivated rule, and only changes ink', () => {
    const light = planSheetLayerSet('road-context')
    const dark = planSheetLayerSet('road-context', {}, { dark: true })
    expect(dark.ids).toEqual(light.ids)
    expect(dark.wholeDeactivated).toBe(false)
    const outline = dark.layers.find((layer) => layer.id === 'road-sheet-otherBlock-outline-0')
    expect(outline?.type === 'line' && outline.paint?.['line-color']).toBe(DARK_PLAN_INK.black)
  })
})

it.each([
  ['HC-NCD', 'ncd'],
  ['hc ncd', 'ncd'],
  ['NVC', 'stream'],
  ['possible HC-NCD', 'stream'],
])('uses the correct sheet symbol for %s', (importedClass, symbol) => {
  expect(
    contextSheetKey({
      ...road(),
      kind: 'stream',
      streamAssessment: { channelWidthM: null, fish: 'unresolved', communityWatershed: 'unresolved', importedClass },
    }),
  ).toBe(symbol)
})
