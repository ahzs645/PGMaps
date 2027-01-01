import { describe, expect, it } from 'vitest'
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { applyBasemapLabels, IMAGERY_ANCHOR, installLidarAnchors, LABEL_ANCHOR, RELIEF_ANCHOR } from './basemaps'
import { installAnalysisLayers } from './mapLayers'
import { installWorkflowLayers } from './workflowMapLayers'
import { installCanopyHeatmaps, type CanopyHeatmaps } from './canopyHeatmaps'
import { applyTreeInspectionMap } from './treeInspectionMap'
import type { AnalysisSummary } from './types'

/** A basemap shaped like the app's CARTO styles: fills, then labels, one of them hidden by the style. */
function basemap(theme: 'light' | 'dark'): StyleSpecification {
  return {
    version: 8,
    sources: { carto: { type: 'vector', url: 'https://example.org/carto.json' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': theme === 'light' ? '#fff' : '#000' } },
      { id: 'water', type: 'fill', source: 'carto', 'source-layer': 'water' },
      { id: 'roads', type: 'line', source: 'carto', 'source-layer': 'transportation' },
      { id: 'place-labels', type: 'symbol', source: 'carto', 'source-layer': 'place' },
      {
        id: 'poi-labels',
        type: 'symbol',
        source: 'carto',
        'source-layer': 'poi',
        layout: { visibility: 'none' },
      },
    ],
  }
}

/**
 * Enough of a MapLibre map to install layers into, with `setStyle` acting as the toolkit's theme
 * switch does: the new style replaces every layer and source the page added itself.
 */
function fakeMap(style: StyleSpecification) {
  let layers: LayerSpecification[] = structuredClone(style.layers)
  let sources: Record<string, SourceSpecification> = structuredClone(style.sources)
  return {
    getStyle: () => ({ version: 8, sources, layers }) as StyleSpecification,
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    // A source the page reached for (`setData` on a GeoJSON one) answers; MapLibre's does the same.
    getSource: (id: string) => (sources[id] ? { ...sources[id], setData() {} } : undefined),
    addSource(id: string, source: SourceSpecification) {
      if (sources[id]) throw Error(`Source ${id} already exists`)
      sources[id] = source
    },
    addLayer(layer: LayerSpecification, before?: string) {
      if (layers.some((existing) => existing.id === layer.id)) throw Error(`Layer ${layer.id} already exists`)
      if (before && !layers.some((existing) => existing.id === before)) throw Error(`No layer ${before} to go under`)
      layers.splice(before ? layers.findIndex((existing) => existing.id === before) : layers.length, 0, layer)
    },
    moveLayer(id: string, before?: string) {
      const [layer] = layers.splice(
        layers.findIndex((existing) => existing.id === id),
        1,
      )
      this.addLayer(layer, before)
    },
    setLayoutProperty(id: string, name: string, value: unknown) {
      const layer = layers.find((existing) => existing.id === id)!
      layer.layout = { ...layer.layout, [name]: value } as never
    },
    setStyle(next: StyleSpecification) {
      layers = structuredClone(next.layers)
      sources = structuredClone(next.sources)
    },
    ids: () => layers.map((layer) => layer.id),
  }
}

const summary = {
  rasters: Object.fromEntries(
    (['height', 'terrain', 'slope', 'cover', 'crowns', 'support', 'confidence'] as const).map((key) => [
      key,
      { file: `${key}.png`, title: key },
    ]),
  ),
  image_coordinates: [
    [-122.82, 53.9],
    [-122.8, 53.9],
    [-122.8, 53.88],
    [-122.82, 53.88],
  ],
} as unknown as AnalysisSummary
const heatmaps = {
  coordinates: summary.image_coordinates,
  rasters: { height: { png_data_url: 'a' }, density2: { png_data_url: 'b' }, density5: { png_data_url: 'c' } },
} as unknown as CanopyHeatmaps
const state = {
  raster: 'height' as const,
  surfaceVisible: true,
  surfaceOpacity: 0.8,
  trees: true,
  buildings: false,
  reference: false,
  minTreeHeight: 2,
}

/** What `LidarMap` and the analysis map run on every style load. */
function install(map: ReturnType<typeof fakeMap>) {
  installLidarAnchors(map as never)
  installAnalysisLayers(map as never, summary, 'https://example.org/analysis/', state)
  installWorkflowLayers(map as never)
  installCanopyHeatmaps(map as never, heatmaps)
  applyTreeInspectionMap(map as never, null, null)
}

const BASEMAP_IDS = new Set(basemap('light').layers.map((layer) => layer.id))
const ours = (ids: string[]) => ids.filter((id) => !BASEMAP_IDS.has(id))

describe('LiDAR layers across a theme or basemap change', () => {
  it('adds every layer back, in the same order, after the style is replaced', () => {
    const map = fakeMap(basemap('light'))
    install(map)
    const before = ours(map.ids())
    expect(before).toContain('analysis-height')
    expect(before).toContain('canopy-heatmap-height')
    expect(before).toContain('workflow-gaps')

    map.setStyle(basemap('dark'))
    expect(ours(map.ids())).toEqual([])
    install(map)
    expect(ours(map.ids())).toEqual(before)

    // A second run on the same style (a load that changed nothing) adds nothing twice.
    expect(() => install(map)).not.toThrow()
    expect(ours(map.ids())).toEqual(before)
  })

  it('keeps imagery, relief and measured surfaces between the basemap fills and its labels', () => {
    const map = fakeMap(basemap('light'))
    install(map)
    const ids = map.ids()
    const at = (id: string) => ids.indexOf(id)
    expect(at('roads')).toBeLessThan(at(IMAGERY_ANCHOR))
    expect(at(IMAGERY_ANCHOR)).toBeLessThan(at(RELIEF_ANCHOR))
    expect(at(RELIEF_ANCHOR)).toBeLessThan(at('analysis-height'))
    expect(at('analysis-height')).toBeLessThan(at(LABEL_ANCHOR))
    expect(at('canopy-heatmap-height')).toBeLessThan(at(LABEL_ANCHOR))
    expect(at(LABEL_ANCHOR)).toBeLessThan(at('place-labels'))
  })

  it('keeps the ground under buildings visible when a waterway label precedes roads and footprints', () => {
    const style = basemap('light')
    style.layers.splice(2, 0, { id: 'waterway_label', source: 'carto', type: 'symbol', 'source-layer': 'waterway' })
    style.layers.splice(4, 0, { id: 'building-top', source: 'carto', type: 'fill', 'source-layer': 'building' })
    const map = fakeMap(style)
    install(map)
    const ids = map.ids()
    expect(ids.indexOf('building-top')).toBeLessThan(ids.indexOf('analysis-support'))
    expect(ids.indexOf('building-top')).toBeLessThan(ids.indexOf('analysis-confidence'))
    expect(ids.indexOf('analysis-confidence')).toBeLessThan(ids.indexOf('waterway_label'))
    expect(ids.indexOf('waterway_label')).toBeLessThan(ids.indexOf('place-labels'))
    expect(map.getLayer('analysis-confidence')?.paint).toMatchObject({ 'raster-resampling': 'nearest' })
    install(map)
    expect(map.ids()).toEqual(ids)
  })

  it('installs on the plain background of No basemap, which has no labels', () => {
    const map = fakeMap(basemapStyles('none')!.dark)
    expect(() => install(map)).not.toThrow()
    const anchors = map.ids().filter((id) => [IMAGERY_ANCHOR, RELIEF_ANCHOR, LABEL_ANCHOR].includes(id))
    expect(anchors).toEqual([IMAGERY_ANCHOR, RELIEF_ANCHOR, LABEL_ANCHOR])
    expect(map.ids().indexOf('analysis-height')).toBeLessThan(map.ids().indexOf(LABEL_ANCHOR))
  })

  it('hides and shows the basemap labels, leaving the ones its style hides hidden', () => {
    const map = fakeMap(basemap('light'))
    const visibility = (id: string) => map.getLayer(id)?.layout?.visibility ?? 'visible'
    applyBasemapLabels(map as never, false, true)
    expect([visibility('place-labels'), visibility('poi-labels')]).toEqual(['none', 'none'])
    applyBasemapLabels(map as never, true)
    expect([visibility('place-labels'), visibility('poi-labels')]).toEqual(['visible', 'none'])
    // A new style starts from its own visibility, whatever was hidden on the old one.
    applyBasemapLabels(map as never, false)
    map.setStyle(basemap('dark'))
    applyBasemapLabels(map as never, true, true)
    expect([visibility('place-labels'), visibility('poi-labels')]).toEqual(['visible', 'none'])
  })

  it('draws the app basemap for Map and Satellite, and a themed plain background for None', () => {
    expect(basemapStyles('map')).toBeUndefined()
    expect(basemapStyles('satellite')).toBeUndefined()
    const none = basemapStyles('none')!
    expect(none.light).not.toBe(none.dark)
    expect(none.light.layers.map((layer) => layer.type)).toEqual(['background'])
  })
})
