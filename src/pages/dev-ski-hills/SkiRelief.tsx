import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { pageDem } from '@/lib/offlinePacks/web/pageDem'
import { MapTerrain, type MapTerrainProps } from '@/components/ui/map-layers'
import type { TreeSource } from './skiDestinations'
import { SkiForest } from './SkiForest'
import {
  reliefPlace,
  WINTER,
  WINTER_INTERVALS,
  contourLabelLayout,
  contourLabelPaint,
  contourLinePaint,
  CONTOUR_LABEL_ZOOM,
} from './winterStyle'

// Mapterhorn's tiles, or a downloaded area's when the page opened with no network (docs/offline-packs.md, The web).
const SKI_DEM = pageDem(MAPTERHORN_DEM)
const DEM: MapTerrainProps['dem'] = SKI_DEM
const [TILES] = DEM.tiles
// The contours read two zooms short of Mapterhorn's 512-pixel tiles; a pack's 256-pixel tiles stop at 12 already.
const CONTOUR_DEM_ZOOM = SKI_DEM.tileSize === 512 ? SKI_DEM.maxZoom - 2 : SKI_DEM.maxZoom
const SKY: maplibregl.SkySpecification = {
  'sky-color': '#a8cbe4',
  'horizon-color': '#f3f8fb',
  'fog-color': '#f7fafc',
  'sky-horizon-blend': 0.6,
  'horizon-fog-blend': 0.6,
  'fog-ground-blend': 0.75,
  'atmosphere-blend': 0,
}

const CONTOURS = 'ski-contours'
let contourTiles: Promise<string> | null = null
/** One source and protocol for the app: MapLibre's protocols are global. */
function contourUrl(): Promise<string> {
  contourTiles ??= import('maplibre-contour').then(({ default: mlcontour }) => {
    const source = new mlcontour.DemSource({
      url: TILES,
      encoding: 'terrarium',
      maxzoom: CONTOUR_DEM_ZOOM,
      worker: true,
      id: 'ski-hill-dem',
    })
    source.setupMaplibre(maplibregl)
    return source.contourProtocolUrl({ thresholds: WINTER_INTERVALS, contourLayer: 'contours' })
  })
  return contourTiles
}

const CONTOUR_LAYERS = [`${CONTOURS}-minor`, `${CONTOURS}-major`, `${CONTOURS}-height`]
const showContours = (map: maplibregl.Map, visible: boolean) => {
  for (const id of CONTOUR_LAYERS)
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
}

/** Shown or hidden in place, never added again: hidden lines ask for no tiles, and showing them keeps those read. */
function Contours({ beforeId, visible }: { beforeId: string | undefined; visible: boolean }) {
  const { map, isLoaded } = useMap()
  const shown = useRef(visible)
  useEffect(() => {
    shown.current = visible
    if (map && isLoaded && map.getStyle()) showContours(map, visible)
  }, [map, isLoaded, visible])
  useEffect(() => {
    if (!map || !isLoaded) return
    let gone = false
    const ids = CONTOUR_LAYERS
    void contourUrl().then((url) => {
      if (gone || !map.getStyle() || map.getSource(CONTOURS)) return
      map.addSource(CONTOURS, { type: 'vector', tiles: [url], minzoom: 11, maxzoom: 16, attribution: DEM.attribution })
      const under = beforeId && map.getLayer(beforeId) ? beforeId : undefined
      const line = (major: boolean): maplibregl.LineLayerSpecification => ({
        id: major ? ids[1] : ids[0],
        type: 'line',
        source: CONTOURS,
        'source-layer': 'contours',
        filter: major ? ['>', ['get', 'level'], 0] : ['==', ['get', 'level'], 0],
        layout: { 'line-join': 'round' },
        paint: contourLinePaint(major),
      })
      map.addLayer(line(false), under)
      map.addLayer(line(true), under)
      map.addLayer(
        {
          id: ids[2],
          type: 'symbol',
          source: CONTOURS,
          'source-layer': 'contours',
          minzoom: CONTOUR_LABEL_ZOOM,
          filter: ['>', ['get', 'level'], 0],
          layout: contourLabelLayout([
            'Montserrat Medium',
            'Open Sans Regular',
            'Noto Sans Regular',
            'Noto Sans CJK JP Regular',
          ]),
          paint: contourLabelPaint(),
        },
        under,
      )
      showContours(map, shown.current)
    })
    return () => {
      gone = true
      if (!map.getStyle()) return
      for (const id of ids) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(CONTOURS)) map.removeSource(CONTOURS)
    }
  }, [map, isLoaded, beforeId])
  return null
}

/**
 * The hill's ground: snow and woods, blue shading and contours, raised into 3D when `terrain` is on.
 * Under imagery only the shading is left.
 */
export function SkiRelief({
  terrain,
  contours = true,
  exaggeration,
  shading,
  winter,
  treeSource,
  coverUrl,
  treesUrl,
  treesBeforeId,
}: {
  terrain: boolean
  /** The contour lines, on the winter map only (the map's options). */
  contours?: boolean
  /** Times the heights are drawn. */
  exaggeration: number
  /** How hard the slopes are shaded, 0 to 1. */
  shading: number
  /** The winter map, not imagery. */
  winter: boolean
  treeSource: TreeSource
  coverUrl: string
  treesUrl: string
  treesBeforeId: string
}) {
  const { map, isLoaded } = useMap()
  const [beforeId, setBeforeId] = useState<string>()
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The style's layers are known only once it has loaded.
    setBeforeId(reliefPlace(map.getStyle().layers.map((layer) => layer.id)))
    setPlaced(true)
  }, [map, isLoaded])
  // MapLibre shades steep ground black unless told otherwise, which turns a mountain to slate.
  useEffect(() => {
    if (placed && map?.getLayer('ski-hillshade'))
      map.setPaintProperty('ski-hillshade', 'hillshade-accent-color', WINTER.steep)
  }, [map, placed])
  if (!placed) return null
  return (
    <>
      <MapTerrain
        id="ski"
        dem={DEM}
        terrain={terrain}
        exaggeration={exaggeration}
        hillshadeIntensity={shading}
        hillshadeShadowColor={WINTER.shadow}
        hillshadeHighlightColor={WINTER.highlight}
        beforeId={beforeId}
        sky={SKY}
      />
      <Contours beforeId={beforeId} visible={winter && contours} />
      <SkiForest
        treeSource={treeSource}
        coverUrl={coverUrl}
        treesUrl={treesUrl}
        beforeId="ski-hillshade"
        treesBeforeId={treesBeforeId}
        visible={winter}
      />
    </>
  )
}
