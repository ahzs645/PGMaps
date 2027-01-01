/**
 * What the stand map draws besides the open view: the analyses kept on from its Layers list, and the 3D explorer's
 * plots. What covers the stand sits under the open view's own layers, what marks places in it over them.
 */
import type { LayerSpecification, Map } from 'maplibre-gl'
import type { AnalysisMode, WorkflowFeature, WorkflowOptions } from '../analysisWorkflows'
import { heatmapKey, isHeatmapMode, type CanopyHeatmaps } from '../canopyHeatmaps'
import { isSpeciesMode } from '../species'
import { CLEARANCE_COLOUR, GAP_COLOURS, PLOT_P95_COLOUR, workflowColour } from '../workflowMapLayers'
import { plotOutlines } from './plots'

export interface StandLayer {
  mode: AnalysisMode
  options: WorkflowOptions
  features: WorkflowFeature[]
  /** The picture, for a canopy heatmap. */
  heatmaps: CanopyHeatmaps | null
}
type StandMap = Pick<
  Map,
  'getStyle' | 'getLayer' | 'getSource' | 'addSource' | 'addLayer' | 'removeLayer' | 'removeSource'
>

const PREFIX = 'stand-'
export const CROWN_COLOUR = '#15803d'
export const PLOT_COLOUR = '#f97316'
export const PLOT_SOURCE = 'explorer-plots'
/** A wide line nobody sees, so a 50 m outline is easy to click and what stands inside it still answers. */
export const PLOT_HIT_LAYER = 'explorer-plots-hit'

/** The layers that draw one kept analysis, without their source. */
export function standLayerSpecs({ mode, options }: Pick<StandLayer, 'mode' | 'options'>): LayerSpecification[] {
  const source = PREFIX + mode
  const fill = (paint: object) => ({ id: source, type: 'fill', source, paint }) as LayerSpecification
  const line = (paint: object) => ({ id: source + '-lines', type: 'line', source, paint }) as LayerSpecification
  if (isHeatmapMode(mode))
    return [
      {
        id: source,
        type: 'raster',
        source,
        paint: { 'raster-opacity': options.heatOpacity, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
      },
    ]
  // Sixteen thousand crowns in their own colours would bury whatever they are combined with: outlines, barely filled.
  if (mode === 'trees')
    return [
      fill({ 'fill-color': CROWN_COLOUR, 'fill-opacity': 0.08 }),
      line({ 'line-color': CROWN_COLOUR, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.3, 18, 1.5] }),
    ]
  if (mode === 'clearance') return [line({ 'line-color': CLEARANCE_COLOUR, 'line-width': 3 })]
  if (mode === 'gaps')
    return [fill({ 'fill-color': GAP_COLOURS.fill, 'fill-opacity': 0.45, 'fill-outline-color': GAP_COLOURS.outline })]
  if (mode === 'plots')
    return [
      fill({ 'fill-color': PLOT_P95_COLOUR, 'fill-opacity': 0.55 }),
      line({ 'line-color': '#6b21a8', 'line-width': 0.6 }),
    ]
  return [
    fill({
      'fill-color': workflowColour(options) ?? '#64748b',
      'fill-opacity': isSpeciesMode(mode) ? options.speciesOpacity : 0.55,
    }),
    line({ 'line-color': '#64748b', 'line-width': 0.5 }),
  ]
}

/** Small shapes and lines: under a map that colours every stand they would not show. */
const MARKS: readonly AnalysisMode[] = ['gaps', 'trees', 'clearance']

/** What each source was last given, so a change elsewhere on the map leaves the drawn layers alone. */
const drawn = new WeakMap<object, StandLayer>()

/** Brings the map's kept analyses to these. Safe after a style change, which drops them all. */
export function applyStandLayers(map: StandMap, layers: readonly StandLayer[]) {
  const wanted = new Set(layers.map((layer) => PREFIX + layer.mode))
  const style = map.getStyle()
  for (const layer of style.layers)
    if ('source' in layer && String(layer.source).startsWith(PREFIX) && !wanted.has(String(layer.source)))
      map.removeLayer(layer.id)
  for (const id of Object.keys(style.sources)) if (id.startsWith(PREFIX) && !wanted.has(id)) map.removeSource(id)

  for (const layer of layers) {
    const id = PREFIX + layer.mode
    const old = map.getSource(id)
    const before = old && drawn.get(old)
    if (before && before.options === layer.options && before.features === layer.features) continue
    if (isHeatmapMode(layer.mode) && !layer.heatmaps) continue
    if (old) {
      for (const spec of standLayerSpecs(layer)) if (map.getLayer(spec.id)) map.removeLayer(spec.id)
      map.removeSource(id)
    }
    if (isHeatmapMode(layer.mode)) {
      const { rasters, coordinates } = layer.heatmaps!
      map.addSource(id, {
        type: 'image',
        url: rasters[heatmapKey(layer.options)].png_data_url,
        coordinates: coordinates as [[number, number], [number, number], [number, number], [number, number]],
      })
    } else map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: layer.features } })
    const anchors = isHeatmapMode(layer.mode)
      ? ['canopy-heatmap-height', 'workflow-gaps']
      : MARKS.includes(layer.mode)
        ? ['workflow-tree-tops']
        : ['workflow-plots']
    const anchor = anchors.find((name) => map.getLayer(name))
    for (const spec of standLayerSpecs(layer)) map.addLayer(spec, anchor)
    const source = map.getSource(id)
    if (source) drawn.set(source, layer)
  }
}

/** The 3D explorer's plots, as outlines over everything else. */
export function applyStandPlots(
  map: Pick<Map, 'getLayer' | 'getSource' | 'addSource' | 'addLayer' | 'setLayoutProperty'>,
  visible: boolean,
) {
  if (!map.getSource(PLOT_SOURCE)) {
    if (!visible) return
    map.addSource(PLOT_SOURCE, { type: 'geojson', data: plotOutlines() })
  }
  const line = (id: string, paint: object) => {
    if (!map.getLayer(id)) map.addLayer({ id, type: 'line', source: PLOT_SOURCE, paint } as LayerSpecification)
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }
  line('explorer-plots-casing', { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.9 })
  line('explorer-plots-line', { 'line-color': PLOT_COLOUR, 'line-width': 2.5 })
  line(PLOT_HIT_LAYER, { 'line-color': PLOT_COLOUR, 'line-width': 16, 'line-opacity': 0 })
}
