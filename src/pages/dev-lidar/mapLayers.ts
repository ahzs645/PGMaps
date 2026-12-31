import type { Map } from 'maplibre-gl'
import type { LidarControl } from 'maplibre-gl-lidar'
import { LABEL_ANCHOR } from './basemaps'
import type { AnalysisSummary, RasterKey } from './types'

export interface AnalysisLayerState {
  raster: RasterKey
  surfaceVisible: boolean
  surfaceOpacity: number
  trees: boolean
  buildings: boolean
  reference: boolean
  minTreeHeight: number
}

/**
 * The analysis map's sources and layers: the processed surfaces under the labels, the candidates
 * and the reference trees over them. Adds only what the style lacks, so it runs on the first load
 * and again after every style change (a theme or basemap switch drops them).
 */
export function installAnalysisLayers(
  map: Pick<Map, 'getSource' | 'addSource' | 'getLayer' | 'addLayer'>,
  summary: Pick<AnalysisSummary, 'rasters' | 'image_coordinates'>,
  analysisBase: string,
  state: AnalysisLayerState,
) {
  const source = (id: string, spec: Parameters<Map['addSource']>[1]) => {
    if (!map.getSource(id)) map.addSource(id, spec)
  }
  const layer = (spec: Parameters<Map['addLayer']>[0], before?: string) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec, before)
  }
  const visible = (shown: boolean) => (shown ? 'visible' : 'none')
  for (const [key, raster] of Object.entries(summary.rasters)) {
    source(`analysis-${key}`, {
      type: 'image',
      url: new URL(raster.file, analysisBase).href,
      coordinates: summary.image_coordinates as [
        [number, number],
        [number, number],
        [number, number],
        [number, number],
      ],
    })
    layer(
      {
        id: `analysis-${key}`,
        type: 'raster',
        source: `analysis-${key}`,
        layout: { visibility: visible(state.surfaceVisible && key === state.raster) },
        paint: {
          'raster-opacity': state.surfaceOpacity,
          'raster-resampling': key === 'crowns' || key === 'confidence' ? 'nearest' : 'linear',
          'raster-fade-duration': 0,
        },
      },
      LABEL_ANCHOR,
    )
  }
  source('roof-candidates', { type: 'geojson', data: new URL('building-candidates.geojson', analysisBase).href })
  layer({
    id: 'roofs-fill',
    type: 'fill',
    source: 'roof-candidates',
    layout: { visibility: visible(state.buildings) },
    paint: { 'fill-color': '#ffb347', 'fill-opacity': 0.3 },
  })
  layer({
    id: 'roofs-line',
    type: 'line',
    source: 'roof-candidates',
    layout: { visibility: visible(state.buildings) },
    paint: { 'line-color': '#ffb347', 'line-width': 2 },
  })
  source('tree-candidates', { type: 'geojson', data: new URL('tree-candidates.geojson', analysisBase).href })
  layer({
    id: 'trees',
    type: 'circle',
    source: 'tree-candidates',
    layout: { visibility: visible(state.trees) },
    filter: ['>=', ['get', 'height_m'], state.minTreeHeight],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1.3, 17, 4.2, 20, 7],
      'circle-color': '#e9ffac',
      'circle-stroke-color': '#284b25',
      'circle-stroke-width': 0.7,
      'circle-opacity': 0.92,
    },
  })
  source('reference-trees', {
    type: 'geojson',
    data: new URL('geolibre-tree-reference.geojson', analysisBase).href,
  })
  source('reference-area', { type: 'geojson', data: new URL('reference-area.geojson', analysisBase).href })
  layer({
    id: 'reference-area',
    type: 'line',
    source: 'reference-area',
    layout: { visibility: visible(state.reference) },
    paint: { 'line-color': '#e052d2', 'line-width': 2, 'line-dasharray': [3, 2] },
  })
  layer({
    id: 'reference-trees',
    type: 'circle',
    source: 'reference-trees',
    layout: { visibility: visible(state.reference) },
    paint: { 'circle-color': '#e052d2', 'circle-radius': 4.5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 },
  })
}

export function applyAnalysisLayers(
  map: Pick<Map, 'setLayoutProperty' | 'setPaintProperty' | 'setFilter'>,
  keys: string[],
  state: AnalysisLayerState,
) {
  for (const key of keys) {
    map.setLayoutProperty(
      `analysis-${key}`,
      'visibility',
      state.surfaceVisible && key === state.raster ? 'visible' : 'none',
    )
    map.setPaintProperty(`analysis-${key}`, 'raster-opacity', state.surfaceOpacity)
  }
  map.setLayoutProperty('trees', 'visibility', state.trees ? 'visible' : 'none')
  map.setFilter('trees', ['>=', ['get', 'height_m'], state.minTreeHeight])
  for (const id of ['reference-trees', 'reference-area'])
    map.setLayoutProperty(id, 'visibility', state.reference ? 'visible' : 'none')
  for (const id of ['roofs-fill', 'roofs-line'])
    map.setLayoutProperty(id, 'visibility', state.buildings ? 'visible' : 'none')
}

/** Also apply after an asynchronous load so a departed workflow cannot reveal points. */
export function applyPointCloudVisibility(
  control: Pick<LidarControl, 'setOpacity' | 'pauseStreaming' | 'resumeStreaming'>,
  id: string | null,
  visible: boolean,
) {
  control.setOpacity(visible ? 1 : 0)
  if (id) {
    if (visible) control.resumeStreaming(id)
    else control.pauseStreaming(id)
  }
}
