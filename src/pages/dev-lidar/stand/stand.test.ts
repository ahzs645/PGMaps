import { readFileSync } from 'node:fs'
import type { FeatureCollection, Polygon } from 'geojson'
import { describe, expect, it } from 'vitest'
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl'
import { ANALYSIS_MODES, INITIAL_ANALYSIS, type AnalysisMode, type WorkflowFeature } from '../analysisWorkflows'
import { resolveLidarRoute, toolPath } from '../workspaceTools'
import { applyStandLayers, applyStandPlots, PLOT_HIT_LAYER, type StandLayer } from './mapLayers'
import {
  isModeShown,
  pinnedFeatures,
  pinnedOptions,
  pinnedUnderActive,
  rowMode,
  setPinned,
  STAND_MODE_GROUPS,
} from './modes'
import { plotCentre, plotPath, STAND_PLOTS, standReturnPath } from './plots'
import { isStandView, STAND_VIEWS, toolEntry, TOOL_ENTRIES } from './views'

describe('stand map views', () => {
  it('keeps every page that became a view at its own address', () => {
    for (const id of ['canopy', 'trees', 'forestry', 'species', 'buildings', 'transects'] as const) {
      const route = resolveLidarRoute(`/dev/lidar/${id}/`, '')
      expect(route).toMatchObject({ valid: true, canonical: `/dev/lidar/${id}/` })
      expect(route.tool?.id).toBe(id)
      expect(isStandView(id)).toBe(true)
      expect(toolEntry(id)).toBe('stand')
    }
    expect(STAND_VIEWS.map((view) => view.label)[0]).toBe('Overview')
  })
  it('is one entry among the tools, and leaves the separate ones separate', () => {
    const ids = TOOL_ENTRIES.map((tool) => tool.id)
    expect(ids).toContain('stand')
    expect(ids).not.toContain('canopy')
    for (const id of ['explorer', 'coverage', 'catalogue', 'inventory', 'compare', 'terrain'] as const)
      expect(ids).toContain(id)
  })
})

describe('stand map layers list', () => {
  const state = (active: AnalysisMode | null, pinned: AnalysisMode[] = [], hidden = false) => ({
    active,
    pinned,
    hidden,
  })
  it('has a row for every analysis but the selected building model and the other species maps', () => {
    const rows = STAND_MODE_GROUPS.flatMap((group) => group.modes)
    const missing = ANALYSIS_MODES.filter((mode) => !rows.includes(mode.id)).map((mode) => mode.id)
    expect(missing.every((mode) => mode === 'models' || rowMode('species', state(mode)) === mode)).toBe(true)
    expect(new Set(rows).size).toBe(rows.length)
  })
  it('keeps analyses from several views at once, and draws the open one only once', () => {
    const pinned = setPinned(setPinned([], 'gaps', true), 'trees', true)
    expect(pinned).toEqual(['gaps', 'trees'])
    expect(pinnedUnderActive(state('trees', pinned))).toEqual(['gaps'])
    expect(setPinned(pinned, 'gaps', false)).toEqual(['trees'])
  })
  it('says whether a row is drawn, the open view’s own by its opacity too', () => {
    expect(isModeShown('gaps', state('gaps'), INITIAL_ANALYSIS)).toBe(true)
    expect(isModeShown('gaps', state('gaps', [], true), INITIAL_ANALYSIS)).toBe(false)
    expect(isModeShown('canopy-height', state('canopy-height'), { ...INITIAL_ANALYSIS, heatOpacity: 0 })).toBe(false)
    expect(isModeShown('trees', state('gaps', ['trees']), INITIAL_ANALYSIS)).toBe(true)
    expect(isModeShown('trees', state('gaps'), INITIAL_ANALYSIS)).toBe(false)
  })
  it('draws a kept analysis with its remembered settings, without its selection or a zero opacity', () => {
    const used = { ...INITIAL_ANALYSIS, mode: 'gaps' as const, threshold: 5 as const, selectedId: 'x', heatOpacity: 0 }
    const kept = pinnedOptions('gaps', used)
    expect(kept).toMatchObject({ mode: 'gaps', threshold: 5, selectedId: null })
    expect(kept.heatOpacity).toBeGreaterThan(0)
    expect(pinnedOptions('gaps', used)).toBe(kept)
    let worked = 0
    const rows = () => (worked++, [])
    expect(pinnedFeatures(kept, rows)).toBe(pinnedFeatures(kept, rows))
    expect(worked).toBe(1)
  })
})

describe('3D explorer plots on the stand map', () => {
  it('outlines the seven plots where the inventory has them', () => {
    const { support } = JSON.parse(
      readFileSync(new URL('../inventory/inventory.generated.json', import.meta.url), 'utf8'),
    ) as { support: FeatureCollection<Polygon, { id: string; returns: number }> }
    expect(STAND_PLOTS.map(({ id, returns }) => ({ id, returns }))).toEqual(
      support.features.map(({ properties: { id, returns } }) => ({ id, returns })),
    )
    STAND_PLOTS.forEach((plot, index) => {
      const ring = support.features[index].geometry.coordinates[0]
      // Seven decimals are a centimetre.
      for (const [x, y] of plot.corners)
        expect(Math.min(...ring.map(([lon, lat]) => Math.hypot(lon - x, lat - y)))).toBeLessThan(2e-7)
    })
  })
  it('goes back to the view a plot was opened from', () => {
    const standMap = '/dev/lidar/forestry/?at=-122.812507%2C53.893755%2C14.64%2C0.0%2C0.0'
    expect(standReturnPath({ standMap }, '4-12')).toBe(standMap)
  })
  it('goes to the plot itself from anywhere else, and never to an address outside the stand map', () => {
    const plot = STAND_PLOTS[2]
    const [lon, lat] = plotCentre(plot)
    for (const state of [
      null,
      { standMap: 'https://example.org/' },
      { standMap: '//example.org/dev/lidar/stand/' },
      { standMap: '/dev/lidar/compare/' },
      { standMap: 4 },
    ]) {
      const url = new URL(standReturnPath(state, plot.id), 'https://example.test')
      expect(url.origin).toBe('https://example.test')
      expect(url.pathname).toBe(toolPath('stand'))
      const at = url.searchParams.get('at')!.split(',').map(Number)
      expect(at[0]).toBeCloseTo(lon, 4)
      expect(at[1]).toBeCloseTo(lat, 4)
    }
    expect(standReturnPath(null, 'a-file')).toBe(toolPath('stand'))
    expect(plotPath('4-12')).toBe('/dev/lidar/explorer/#plot=4-12')
  })
})

const BASE = ['canopy-heatmap-height', 'workflow-gaps', 'workflow-plots', 'workflow-forest', 'workflow-tree-tops']
function fakeMap() {
  const layers: LayerSpecification[] = BASE.map((id) => ({ id, type: 'background' }))
  const sources: Record<string, SourceSpecification> = {}
  let added = 0
  return {
    getStyle: () => ({ version: 8, sources: { ...sources }, layers: [...layers] }) as StyleSpecification,
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    getSource: (id: string) => sources[id],
    addSource(id: string, source: SourceSpecification) {
      if (sources[id]) throw Error(`Source ${id} already exists`)
      sources[id] = source
      added++
    },
    addLayer(layer: LayerSpecification, before?: string) {
      if (this.getLayer(layer.id)) throw Error(`Layer ${layer.id} already exists`)
      layers.splice(before ? layers.findIndex((item) => item.id === before) : layers.length, 0, layer)
    },
    removeLayer(id: string) {
      layers.splice(
        layers.findIndex((layer) => layer.id === id),
        1,
      )
    },
    removeSource(id: string) {
      if (layers.some((layer) => 'source' in layer && layer.source === id)) throw Error(`Source ${id} is in use`)
      delete sources[id]
    },
    setLayoutProperty(id: string, name: string, value: unknown) {
      const layer = layers.find((item) => item.id === id)!
      layer.layout = { ...layer.layout, [name]: value } as never
    },
    ids: () => layers.map((layer) => layer.id),
    added: () => added,
  }
}

describe('drawing the kept layers', () => {
  const features: WorkflowFeature[] = []
  const layer = (mode: AnalysisMode): StandLayer => ({ mode, options: pinnedOptions(mode), features, heatmaps: null })
  it('puts colour maps under the open view’s layers and marks over them, redraws only what changed and takes the rest away', () => {
    const map = fakeMap()
    const kept = [layer('gaps'), layer('texture'), layer('trees')]
    applyStandLayers(map as never, kept)
    expect(map.ids()).toEqual([
      'canopy-heatmap-height',
      'workflow-gaps',
      'stand-texture',
      'stand-texture-lines',
      'workflow-plots',
      'workflow-forest',
      'stand-gaps',
      'stand-trees',
      'stand-trees-lines',
      'workflow-tree-tops',
    ])
    applyStandLayers(map as never, kept)
    expect(map.added()).toBe(3)
    applyStandLayers(map as never, [{ ...layer('trees'), features: [] }])
    expect(map.added()).toBe(4)
    expect(map.ids()).not.toContain('stand-gaps')
    applyStandLayers(map as never, [])
    expect(map.ids()).toEqual(BASE)
  })
  it('waits for a heatmap’s picture', () => {
    const map = fakeMap()
    applyStandLayers(map as never, [layer('canopy-height')])
    expect(map.ids()).toEqual(BASE)
  })
  it('adds the plots once and then only shows or hides them', () => {
    const map = fakeMap()
    applyStandPlots(map as never, false)
    expect(map.ids()).toEqual(BASE)
    applyStandPlots(map as never, true)
    applyStandPlots(map as never, false)
    expect(map.added()).toBe(1)
    expect(map.getLayer(PLOT_HIT_LAYER)?.layout).toEqual({ visibility: 'none' })
  })
})
