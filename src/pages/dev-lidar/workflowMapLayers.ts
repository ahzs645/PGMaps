import { isSpeciesMode, speciesLegend, SPECIES_COLOURS } from './species'
import type { ExpressionSpecification, GeoJSONSource, Map, LayerSpecification } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { LABEL_ANCHOR } from './basemaps'
import { isForestMode, FOREST_PALETTES } from './forestry'
import type { WorkflowFeature, WorkflowOptions } from './analysisWorkflows'
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
/** Colours the workflow layers and the legend (`LidarLegend.tsx`) both read. */
export const GAP_COLOURS = { fill: '#22d3ee', outline: '#075985' } as const
export const PLOT_P95_RAMP = [
  [0, '#faf5ff'],
  [10, '#d8b4fe'],
  [20, '#a855f7'],
  [35, '#581c87'],
] as const
export const PLOT_P95_COLOUR = ['interpolate', ['linear'], ['get', 'p95_m'], ...PLOT_P95_RAMP.flat()]
export const CLEARANCE_COLOUR = '#f472b6'

/** A feature's fill by the analysis: each crown's own colour, the species, or the analysis's ramp. */
export function workflowColour(options: WorkflowOptions): ExpressionSpecification | undefined {
  if (options.mode === 'trees') return ['get', 'tree_colour']
  const categorical = isSpeciesMode(options.mode) && speciesLegend(options).categorical
  if (categorical)
    return [
      'match',
      ['coalesce', ['get', 'leading'], ''],
      ...Object.entries(SPECIES_COLOURS).flat(),
      '#94a3b8',
    ] as unknown as ExpressionSpecification
  const { min, max, colors } = isSpeciesMode(options.mode)
    ? speciesLegend(options)
    : isForestMode(options.mode)
      ? FOREST_PALETTES[options.mode]
      : { min: 0, max: 0, colors: [] }
  if (!colors.length) return undefined
  const ramp: ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['get', 'map_value'],
    min,
    colors[0],
    (min + max) / 2,
    colors[1],
    max,
    colors[2],
  ]
  return isSpeciesMode(options.mode) ? ['case', ['==', ['get', 'map_value'], null], '#94a3b8', ramp] : ramp
}
export const WORKFLOW_LAYERS = [
  'workflow-gaps',
  'workflow-plots',
  'workflow-plot-lines',
  'workflow-clearance',
  'workflow-forest',
  'workflow-forest-lines',
  'workflow-tree-tops',
  'workflow-selected',
]
export function installWorkflowLayers(map: Map) {
  if (!map.getSource('workflow-features')) map.addSource('workflow-features', { type: 'geojson', data: EMPTY })
  if (!map.getSource('workflow-selection')) map.addSource('workflow-selection', { type: 'geojson', data: EMPTY })
  if (!map.getSource('workflow-tree-tops')) map.addSource('workflow-tree-tops', { type: 'geojson', data: EMPTY })
  // Put thematic fills below context labels; retain selection outlines above candidates.
  const add = (layer: LayerSpecification) => map.addLayer(layer, layer.type === 'fill' ? LABEL_ANCHOR : undefined)
  const hidden = { visibility: 'none' } as const
  if (!map.getLayer('workflow-gaps'))
    add({
      id: 'workflow-gaps',
      type: 'fill',
      source: 'workflow-features',
      layout: hidden,
      paint: { 'fill-color': GAP_COLOURS.fill, 'fill-opacity': 0.45, 'fill-outline-color': GAP_COLOURS.outline },
    })
  if (!map.getLayer('workflow-plots'))
    add({
      id: 'workflow-plots',
      type: 'fill',
      source: 'workflow-features',
      layout: hidden,
      paint: {
        'fill-color': PLOT_P95_COLOUR as unknown as ExpressionSpecification,
        'fill-opacity': 0.55,
      },
    })
  if (!map.getLayer('workflow-plot-lines'))
    add({
      id: 'workflow-plot-lines',
      type: 'line',
      source: 'workflow-features',
      layout: hidden,
      paint: { 'line-color': '#6b21a8', 'line-width': 0.6 },
    })
  if (!map.getLayer('workflow-clearance'))
    add({
      id: 'workflow-clearance',
      type: 'line',
      source: 'workflow-features',
      layout: hidden,
      paint: { 'line-color': CLEARANCE_COLOUR, 'line-width': 3 },
    })
  if (!map.getLayer('workflow-forest'))
    add({
      id: 'workflow-forest',
      type: 'fill',
      source: 'workflow-features',
      layout: hidden,
      paint: {
        'fill-color': ['interpolate', ['linear'], ['get', 'map_value'], 0, '#fff7ed', 0.5, '#fb923c', 1, '#7c2d12'],
        'fill-opacity': 0.65,
      },
    })
  if (!map.getLayer('workflow-forest-lines'))
    add({
      id: 'workflow-forest-lines',
      type: 'line',
      source: 'workflow-features',
      layout: hidden,
      paint: { 'line-color': '#64748b', 'line-width': 0.5 },
    })
  if (!map.getLayer('workflow-tree-tops'))
    add({
      id: 'workflow-tree-tops',
      type: 'circle',
      source: 'workflow-tree-tops',
      layout: hidden,
      paint: {
        'circle-color': '#ffffff',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 19, 4],
        'circle-stroke-color': '#14532d',
        'circle-stroke-width': 1,
      },
    })
  if (!map.getLayer('workflow-selected'))
    add({
      id: 'workflow-selected',
      type: 'line',
      source: 'workflow-selection',
      layout: hidden,
      paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-dasharray': [2, 1] },
    })
}
export function applyWorkflowLayers(
  map: Pick<Map, 'getSource' | 'setLayoutProperty' | 'setPaintProperty'>,
  options: WorkflowOptions,
  features: WorkflowFeature[],
  selectedId: string | null,
) {
  const shown =
    options.mode === 'trees' && options.treeOnlySelected
      ? features.filter((f) => f.properties.id === selectedId)
      : features
  ;(map.getSource('workflow-tree-tops') as GeoJSONSource).setData({
    type: 'FeatureCollection',
    features:
      options.mode === 'trees'
        ? shown.map((f) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: f.properties.focus! },
            properties: { id: f.properties.id },
          }))
        : [],
  })
  ;(map.getSource('workflow-features') as GeoJSONSource).setData({ type: 'FeatureCollection', features: shown })
  ;(map.getSource('workflow-selection') as GeoJSONSource).setData({
    type: 'FeatureCollection',
    features: features.filter((f) => f.properties.id === selectedId),
  })
  map.setPaintProperty('workflow-forest', 'fill-opacity', isSpeciesMode(options.mode) ? options.speciesOpacity : 0.65)
  if (options.mode === 'trees') {
    map.setPaintProperty(
      'workflow-forest',
      'fill-color',
      options.treeShowPoints
        ? ['case', ['==', ['get', 'id'], selectedId ?? ''], '#f59e0b', '#64748b']
        : workflowColour(options),
    )
    if (options.treeShowPoints)
      map.setPaintProperty('workflow-forest', 'fill-opacity', [
        'case',
        ['==', ['get', 'id'], selectedId ?? ''],
        0.2,
        0.06,
      ])
  }
  if (isSpeciesMode(options.mode) || isForestMode(options.mode))
    map.setPaintProperty('workflow-forest', 'fill-color', workflowColour(options))
  const active =
    options.mode === 'trees'
      ? ['workflow-forest', 'workflow-forest-lines', 'workflow-tree-tops']
      : isForestMode(options.mode) || isSpeciesMode(options.mode)
        ? ['workflow-forest', 'workflow-forest-lines']
        : options.mode === 'gaps'
          ? ['workflow-gaps']
          : options.mode === 'plots'
            ? ['workflow-plots', 'workflow-plot-lines']
            : options.mode === 'clearance'
              ? ['workflow-clearance']
              : []
  if (features.length && selectedId && options.mode !== 'models') active.push('workflow-selected')
  for (const id of WORKFLOW_LAYERS) map.setLayoutProperty(id, 'visibility', active.includes(id) ? 'visible' : 'none')
}
