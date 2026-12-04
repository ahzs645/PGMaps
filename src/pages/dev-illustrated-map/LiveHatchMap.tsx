/**
 * The geographic illustration as a live map: the same recipe and coverage as the drawing, as map
 * tiles drawn in a worker (`MapHatchLayer`), so a pan shows more of the same field and zooming
 * keeps the strokes' size on screen; the drawing's highways as map lines; and its trees, motifs,
 * shields, places and names standing on the ground (`LiveIllustrations`). The land is the
 * drawing's own, put back on the ground. The workshop's *Map layers* switch each part.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { organicHatchRecipe, sdfGrainPattern, type OrganicHatchRecipe } from '@pgmaps/geo-toolkit/patterns'
import { geojsonBasemapStyle } from '@pgmaps/geo-toolkit/map'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { MapFillLayer, MapHatchLayer, MapTerrain, type MapHatchStatus } from '@/components/ui/map-layers'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { REGIONAL_RELIEF_MAX_ZOOM } from '@/components/ui/map-regional-relief'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import { mapPatternPixelRatio } from '@/lib/mapSheet/mapSymbols'
import { outsideOf, type LiveGround } from '@/lib/illustratedMap/liveGround'
import type { HatchOptions, PatchHatchStyleOptions } from '@/lib/illustratedMap'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'
import { MapLineLayer } from '@/components/ui/map-layers'
import type { GeographicMapOptions, HiddenRoadStretch, LandFilter } from '@/lib/illustratedMap/geographic'
import {
  liveDrawingZoom,
  liveFrameBounds,
  liveHatchAreas,
  liveIllustrations,
  liveLandGeoJson,
  liveRoadsGeoJson,
} from '@/lib/illustratedMap/liveGeography'
import LiveIllustrations from './LiveIllustrations'
import ShaderHatchLayer from './ShaderHatchLayer'

/** The layer's id, which measurements and captures look up. */
export const LIVE_HATCH_LAYER_ID = 'illustrated-live-hatch'
/** The GPU hatch's layer id (`hatchDrawing: 'shader'`). */
export const SHADER_HATCH_LAYER_ID = 'illustrated-shader-hatch'

export interface LiveHatchMapProps {
  /**
   * Opens the drawing, offered when the live map cannot start (no WebGL, a lost GPU): the workshop
   * keeps its settings and the drawing, which needs no GPU, stays one click away.
   */
  onShowDrawing?: () => void
  /** The hatch's own tile work (`MapHatchLayer`'s `onStatus`), for the workshop's status line. */
  onHatchStatus?: (status: MapHatchStatus) => void
  coverage: NonNullable<GeographicMapOptions['coverage']>
  hatchStyle: NonNullable<GeographicMapOptions['hatchStyle']>
  hatch: HatchOptions
  patchHatch: PatchHatchStyleOptions
  /** How the hatch meets its coverage's edge, as the drawing's `hatchEdge`. */
  hatchEdge?: GeographicMapOptions['hatchEdge']
  /** Water kept along every shore, CSS pixels, as the drawing's channel gap in its units. */
  channelGap?: number
  /** Lakes and the smallest islands and lakes, as the drawing's `lakes`, `minIslandKm2` and `minLakeKm2`. */
  land?: LandFilter
  /** The workshop's *Map layers*; all on when absent. */
  layers?: { hatching?: boolean; roads?: boolean; symbols?: boolean; labels?: boolean }
  /** Road stretches left off, as the drawing's `hiddenRoads`. */
  hiddenRoads?: readonly HiddenRoadStretch[]
  /** The names, their outline and their fonts, as the drawing's. */
  labelSet?: GeographicMapOptions['labelSet']
  composition?: GeographicMapOptions['composition']
  lettering?: GeographicMapOptions['lettering']
  /**
   * What lies under the hatch on the province, the live map only (the drawing has no ground):
   * the hill shading, a paper grain, each off unless switched on.
   */
  ground?: LiveGround
  /**
   * How the hatch is drawn: `tiles` (the default), the drawing's own strokes as map tiles from a
   * worker; `shader`, a trial, straight strokes drawn by the GPU from the ground, which grow
   * smoothly with the zoom rather than jumping at each whole one (`ShaderHatchLayer`).
   */
  hatchDrawing?: 'tiles' | 'shader'
  /** The map's box; a fixed height by default, `h-full` to fill a map page's pane. */
  className?: string
}

/**
 * Opens the map on the drawing's whole frame, whatever the screen: a phone's narrow map shows all
 * of it rather than the middle at a desktop's zoom. Once, so a pan or zoom is never undone.
 */
function FitFrame({ bounds }: { bounds: [[number, number], [number, number]] }) {
  const { map } = useMap()
  const fitted = useRef<unknown>(null)
  useEffect(() => {
    if (!map || fitted.current === map) return
    fitted.current = map
    map.fitBounds(bounds, { padding: 16, duration: 0 })
  }, [map, bounds])
  return null
}

/**
 * A road width in drawing units as a map width: the drawn width at the drawing's own scale,
 * following the map's scale round it from half to one and a half times.
 */
function roadWidth(drawn: number) {
  const zoom = liveDrawingZoom()
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    zoom - 1,
    drawn * 0.5,
    zoom + Math.log2(1.5),
    drawn * 1.5,
  ] as const
}
const PRIMARY = ['==', ['get', 'role'], 'primary'] as const

/** Under the hatch (order 2), over the province's paper (order 1). */
const RELIEF_ORDER = 1.2
const RELIEF_ID = 'illustrated-ground-relief'
const RELIEF_DEM = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium' as const,
  maxZoom: REGIONAL_RELIEF_MAX_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}

/**
 * Faint hill shading from the open Terrarium tiles. `MapTerrain` places its layer by `beforeId`
 * only, which the map's layer order (every `layerOrder` group moved to the top in turn) would bury
 * under the basemap; registered in that order, it stays between the paper and the hatch.
 */
function GroundRelief() {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    return registerMapLayerOrder(map, [`${RELIEF_ID}-hillshade`], RELIEF_ORDER)
  }, [map, isLoaded])
  return (
    <MapTerrain
      id={RELIEF_ID}
      dem={RELIEF_DEM}
      reliefOnly
      hillshadeIntensity={0.22}
      hillshadeShadowColor={MAP_PALETTE.canopy}
      hillshadeHighlightColor={MAP_PALETTE.paper}
    />
  )
}
const SUPPORTING = ['==', ['get', 'role'], 'supporting'] as const

/** The workshop's settings as a saved recipe: artboard pixels become CSS pixels on the map. */
export function liveRecipe({
  hatchStyle,
  hatch,
  patchHatch,
}: Pick<LiveHatchMapProps, 'hatchStyle' | 'hatch' | 'patchHatch'>): OrganicHatchRecipe {
  const color = MAP_PALETTE.hatch.toLowerCase()
  if (hatchStyle === 'patch') {
    const { patchSize, lean, leanBias, seam, join, ...rest } = patchHatch
    return organicHatchRecipe({
      style: 'patch',
      ...rest,
      // `join` only when named: absent draws the default reach, 0 cuts at the seams.
      patch: { patchSize, lean, leanBias, seam, ...(join !== undefined ? { join } : {}) },
      color,
    })
  }
  return organicHatchRecipe({ ...hatch, color })
}

export default function LiveHatchMap(props: LiveHatchMapProps) {
  const styles = useMemo(() => {
    const style = geojsonBasemapStyle({
      land: liveLandGeoJson('land'),
      water: MAP_PALETTE.ocean,
      landColor: MAP_PALETTE.surrounding,
      borderWidth: 0,
    })
    return { light: style, dark: style }
  }, [])
  const { lakes = true, minIslandKm2 = 0, minLakeKm2 = 0 } = props.land ?? {}
  const filtered = !lakes || minIslandKm2 > 0 || minLakeKm2 > 0
  // The basemap keeps every lake and island (a new style would reload the map). When the land is
  // filtered, the frame's land is drawn over it as filtered, under the province; islands left out
  // then still show in the basemap's land colour, without hatch.
  const filter = useMemo(() => ({ lakes, minIslandKm2, minLakeKm2 }), [lakes, minIslandKm2, minLakeKm2])
  const province = useMemo(() => liveLandGeoJson('bcLand', filter), [filter])
  const land = useMemo(() => liveLandGeoJson('land', filter), [filter])
  const areas = liveHatchAreas(props.coverage, filter)
  const recipe = useMemo(
    () => liveRecipe(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the recipe follows these values, not the props object
    [props.hatchStyle, props.hatch, props.patchHatch],
  )
  const relief = props.ground?.relief ?? false
  const grain = props.ground?.grain ?? false
  // The relief covers the whole view, sea floor included: everything off the province is painted
  // again over it, the land beyond in its own colour and the water in the sea's.
  const offProvince = useMemo(() => (relief ? outsideOf(province) : null), [relief, province])
  const offLand = useMemo(() => (relief ? outsideOf(land) : null), [relief, land])
  const grainImage = useMemo(
    () => (grain ? sdfGrainPattern({ pixelRatio: mapPatternPixelRatio(window.devicePixelRatio || 1) }) : null),
    [grain],
  )
  const frame = useMemo(() => liveFrameBounds(), [])
  const [[west, south], [east, north]] = frame
  const shown = { hatching: true, roads: true, symbols: true, labels: true, ...props.layers }
  const roads = useMemo(() => liveRoadsGeoJson(props.hiddenRoads), [props.hiddenRoads])
  const pieces = useMemo(
    () => liveIllustrations({ composition: props.composition, labelSet: props.labelSet, lettering: props.lettering }),
    [props.composition, props.labelSet, props.lettering],
  )
  // MapLibre can fail as it starts (no WebGL2, a lost GPU). Say so here, with the cause, rather than
  // letting the route's error screen take the whole workshop and its settings with it.
  const [createError, setCreateError] = useState<string | null>(null)
  if (createError)
    return (
      <div
        className={props.className ?? 'h-[min(72vh,760px)] min-h-[420px] overflow-hidden rounded-lg border'}
        data-testid="live-hatch-map-unavailable"
      >
        <div className="mx-auto max-w-md p-6">
          <InlineAlert tone="warning" title="The live map could not start in this browser">
            <p>{createError}</p>
            <p className="mt-2">
              The live map needs WebGL. The drawing does not: it shows the same map with your settings.
            </p>
            {props.onShowDrawing && (
              <Button size="sm" className="mt-3" onClick={props.onShowDrawing}>
                Open the drawing
              </Button>
            )}
          </InlineAlert>
        </div>
      </div>
    )
  return (
    <div
      className={props.className ?? 'h-[min(72vh,760px)] min-h-[420px] overflow-hidden rounded-lg border'}
      data-testid="live-hatch-map"
    >
      <Map
        styles={styles}
        viewport={{ center: [(west + east) / 2, (south + north) / 2], zoom: 4.6 }}
        onCreateError={(error) =>
          setCreateError(error instanceof Error && error.message ? error.message : 'The map failed to start.')
        }
        controls={<MapControls showZoom />}
      >
        {filtered && (
          <MapFillLayer
            data={land}
            fillColor={MAP_PALETTE.surrounding}
            fillOpacity={1}
            lineWidth={0}
            lineOpacity={0}
            interactive={false}
            layerOrder={0}
          />
        )}
        <MapFillLayer
          data={province}
          fillColor={MAP_PALETTE.paper}
          fillOpacity={1}
          lineWidth={0}
          lineOpacity={0}
          interactive={false}
          layerOrder={1}
        />
        {relief && offProvince && offLand && (
          <>
            <GroundRelief />
            <MapFillLayer
              data={offProvince}
              fillColor={MAP_PALETTE.surrounding}
              fillOpacity={1}
              lineWidth={0}
              lineOpacity={0}
              interactive={false}
              layerOrder={1.3}
            />
            <MapFillLayer
              data={offLand}
              fillColor={MAP_PALETTE.ocean}
              fillOpacity={1}
              lineWidth={0}
              lineOpacity={0}
              interactive={false}
              layerOrder={1.4}
            />
          </>
        )}
        {grain && grainImage && (
          // Specks in the hatch's own green, drawn sharp at any zoom (an SDF pattern takes the fill colour).
          <MapFillLayer
            data={province}
            fillColor={MAP_PALETTE.canopy}
            fillOpacity={0.35}
            fillPattern={grainImage}
            lineWidth={0}
            lineOpacity={0}
            interactive={false}
            layerOrder={1.6}
          />
        )}
        {props.hatchDrawing === 'shader' ? (
          <ShaderHatchLayer
            id={SHADER_HATCH_LAYER_ID}
            recipe={recipe}
            areas={areas}
            layerOrder={2}
            visible={shown.hatching}
          />
        ) : (
          <MapHatchLayer
            id={LIVE_HATCH_LAYER_ID}
            recipe={recipe}
            areas={areas}
            edge={props.hatchEdge ?? 'cut'}
            layerOrder={2}
            visible={shown.hatching}
            onStatus={props.onHatchStatus}
          />
        )}
        {(props.channelGap ?? 0) > 0 && (
          // Every shore drawn in the sea's colour over the land and hatch: the drawing's channel gap.
          <MapFillLayer
            data={land}
            fillColor={MAP_PALETTE.ocean}
            fillOpacity={0}
            lineColor={MAP_PALETTE.ocean}
            lineWidth={props.channelGap}
            lineOpacity={1}
            interactive={false}
            layerOrder={3}
          />
        )}
        {/* The drawing's highways: a white casing under each line, supporting routes dashed. */}
        <MapLineLayer
          data={roads}
          sourceKey="illustrated-roads"
          filter={SUPPORTING}
          color="#ffffff"
          width={roadWidth(5.2)}
          opacity={1}
          interactive={false}
          visible={shown.roads}
          layerOrder={4}
        />
        <MapLineLayer
          data={roads}
          sourceKey="illustrated-roads"
          filter={SUPPORTING}
          color={MAP_PALETTE.canopy}
          width={roadWidth(2.3)}
          dashArray={[6 / 2.3, 6 / 2.3]}
          opacity={1}
          interactive={false}
          visible={shown.roads}
          layerOrder={5}
        />
        <MapLineLayer
          data={roads}
          sourceKey="illustrated-roads"
          filter={PRIMARY}
          color="#ffffff"
          width={roadWidth(7.8)}
          opacity={1}
          interactive={false}
          visible={shown.roads}
          layerOrder={6}
        />
        <MapLineLayer
          data={roads}
          sourceKey="illustrated-roads"
          filter={PRIMARY}
          color={MAP_PALETTE.emerald}
          width={roadWidth(4.6)}
          opacity={1}
          interactive={false}
          visible={shown.roads}
          layerOrder={7}
        />
        <LiveIllustrations pieces={pieces} symbols={shown.symbols} labels={shown.labels} />
        <FitFrame bounds={frame} />
      </Map>
    </div>
  )
}
