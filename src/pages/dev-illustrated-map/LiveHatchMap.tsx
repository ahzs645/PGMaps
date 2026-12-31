/**
 * The geographic illustration as a live map: the same recipe and coverage as the drawing, as map
 * tiles drawn in a worker (`MapHatchLayer`), so a pan shows more of the same field and zooming
 * keeps the strokes' size on screen; the drawing's highways as map lines; and its trees, motifs,
 * shields, places and names standing on the ground (`LiveIllustrations`). The land is the
 * drawing's own, put back on the ground. The workshop's *Map layers* switch each part.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import {
  sdfGrainPattern,
  type GrowingTileId,
  type LngLatRings,
  type OrganicHatchRecipe,
} from '@pgmaps/geo-toolkit/patterns'
import { geojsonBasemapStyle } from '@pgmaps/geo-toolkit/map'
import { Map, MapControls, useMap } from '@/components/ui/map'
import {
  MapFillLayer,
  MapGrowingInkLayer,
  MapHatchLayer,
  MapTerrain,
  type GrowingInkStatus,
  type MapHatchStatus,
} from '@/components/ui/map-layers'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { REGIONAL_RELIEF_MAX_ZOOM } from '@/components/ui/map-regional-relief'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import { mapPatternPixelRatio } from '@/lib/mapSheet/mapSymbols'
import { outsideOf, type LiveGround } from '@/lib/illustratedMap/liveGround'
import type { HatchOptions, PatchHatchStyleOptions } from '@/lib/illustratedMap'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'
import { hatchRecipeFromSettings } from '@/lib/illustratedMap/mapTheme'
import { MapLineLayer } from '@/components/ui/map-layers'
import type { GeographicMapOptions, HiddenRoadStretch, LandFilter } from '@/lib/illustratedMap/geographic'
import {
  illustrationScale,
  liveDrawingZoom,
  liveFrameBounds,
  liveHatchAreas,
  liveIllustrations,
  liveLandGeoJson,
  liveRoadsGeoJson,
} from '@/lib/illustratedMap/liveGeography'
import {
  atlasHatchAreas,
  filterPolygons,
  namesGeoJson,
  polygonsGeoJson,
  riversGeoJson,
  shoresGeoJson,
  unpackPolygons,
} from '@/lib/illustratedMap/liveAtlas'
import LiveIllustrations from './LiveIllustrations'
import LiveLegend, { type LiveLegendProps } from './LiveLegend'
import LiveNames, { useNameFamilies } from './LiveNames'
import { riverLevelsSooner } from '@/lib/illustratedMap/liveDensity'
import { DEFAULT_LIVE_DETAIL, type LiveDetail } from './liveDetail'
import type { LiveInkSettings } from './liveInk.worker'
import { useLiveInk } from './useLiveInk'

/** The layer's id, which measurements and captures look up. */
export const LIVE_HATCH_LAYER_ID = 'illustrated-live-hatch'
/** The growing hatch and the trees and mountains, by the same use. */
export const LIVE_GROWING_HATCH_LAYER_ID = 'illustrated-growing-hatch'
export const LIVE_STAMPS_LAYER_ID = 'illustrated-stamps'

export interface LiveHatchMapProps {
  /**
   * Opens the drawing, offered when the live map cannot start (no WebGL, a lost GPU): the workshop
   * keeps its settings and the drawing, which needs no GPU, stays one click away.
   */
  onShowDrawing?: () => void
  /** The hatch's own tile work (the layer's `onStatus`), for the workshop's status line. */
  onHatchStatus?: (status: Pick<MapHatchStatus, 'drawing' | 'error'>) => void
  coverage: NonNullable<GeographicMapOptions['coverage']>
  hatchStyle: NonNullable<GeographicMapOptions['hatchStyle']>
  hatch: HatchOptions
  patchHatch: PatchHatchStyleOptions
  ridgeHatch: HatchOptions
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
  /** What comes in as the map zooms; all of it by default. */
  detail?: LiveDetail
  /** The legend's switches, kept by the page; no legend when absent. */
  legend?: Pick<LiveLegendProps, 'switches' | 'onToggle' | 'onShowSymbols'>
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
 * following the map's scale down to half of it zoomed out, and no wider than drawn zoomed in.
 */
function roadWidth(drawn: number) {
  const zoom = liveDrawingZoom()
  return ['interpolate', ['exponential', 2], ['zoom'], zoom - 1, drawn * 0.5, zoom, drawn] as const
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
/** Lines offshore that follow the coast: how far out each is, CSS pixels, and its ink. */
const COAST_LINES = [
  { away: 26, ink: '#C3D2D0' },
  { away: 16, ink: '#AFC5C2' },
  { away: 7.5, ink: '#93B3AF' },
] as const
/** They would run together where the whole coast is small: they part as it grows. */
const coastWidth = (away: number, ink: number) =>
  ['interpolate', ['linear'], ['zoom'], 3, away * 0.5 + ink, 6, away + ink, 9, 2 * away + ink] as const

/**
 * Small islands get theirs as they come close: along BC's coast their lines are most of the work
 * of a frame, and drawn small they only merge into the lines of the land behind.
 */
const COAST_FILTER = [
  '>=',
  ['get', 'km2'],
  ['step', ['zoom'], 150, 6, 40, 7, 12, 8, 4, 9, 1.2, 10, 0.3, 11, 0],
] as const

/** A river by its order (6 to 9), from a hairline to a band. */
const riverWidth = (extra: number) => {
  const at = (k: number) => ['+', extra, ['*', k, ['^', 1.75, ['-', ['get', 'order'], 7]]]]
  return ['interpolate', ['exponential', 1.5], ['zoom'], 4, at(0.35), 7, at(1.1), 10, at(3), 14, at(12)] as const
}
/** The smaller rivers wait for the zoom that has room for them, `sooner` levels before by their dial. */
const riverOpacity = (sooner: number) =>
  [
    'interpolate',
    ['linear'],
    ['zoom'],
    4.5 - sooner,
    ['match', ['get', 'order'], [6, 7], 0, 1],
    6 - sooner,
    ['match', ['get', 'order'], 6, 0, 1],
    7.5 - sooner,
    1,
  ] as const

const SUPPORTING = ['==', ['get', 'role'], 'supporting'] as const

/** The workshop's settings as a saved recipe: artboard pixels become CSS pixels on the map. */
export function liveRecipe({
  hatchStyle,
  hatch,
  patchHatch,
  ridgeHatch,
}: Pick<LiveHatchMapProps, 'hatchStyle' | 'hatch' | 'patchHatch' | 'ridgeHatch'>): OrganicHatchRecipe {
  return hatchRecipeFromSettings(hatchStyle, hatch, patchHatch, MAP_PALETTE.hatch.toLowerCase(), ridgeHatch)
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
  const { ink, error: inkError } = useLiveInk()
  const detail = props.detail ?? DEFAULT_LIVE_DETAIL
  const { lakes = true, minIslandKm2 = 0, minLakeKm2 = 0 } = props.land ?? {}
  const filtered = !lakes || minIslandKm2 > 0 || minLakeKm2 > 0
  // The basemap keeps every lake and island (a new style would reload the map). When the land is
  // filtered, the frame's land is drawn over it as filtered, under the province; islands left out
  // then still show in the basemap's land colour, without hatch.
  const filter = useMemo(() => ({ lakes, minIslandKm2, minLakeKm2 }), [lakes, minIslandKm2, minLakeKm2])
  // The atlas is the drawing's land carried on past its frame, once it is here.
  const atlas = useMemo(() => {
    if (!ink) return null
    const { atlas: file } = ink
    return {
      bc: unpackPolygons(file.bcLand, file.unit),
      land: unpackPolygons(file.land, file.unit),
      coastal: unpackPolygons(file.coastal, file.unit).flat(),
      rivers: riversGeoJson(file),
    }
  }, [ink])
  const atlasLand = useMemo(
    () => (atlas ? { bc: filterPolygons(atlas.bc, filter), land: filterPolygons(atlas.land, filter) } : null),
    [atlas, filter],
  )
  const province = useMemo(
    () => (atlasLand ? polygonsGeoJson(atlasLand.bc) : liveLandGeoJson('bcLand', filter)),
    [atlasLand, filter],
  )
  const land = useMemo(
    () => (atlasLand ? polygonsGeoJson(atlasLand.land) : liveLandGeoJson('land', filter)),
    [atlasLand, filter],
  )
  const shores = useMemo(() => (atlasLand ? shoresGeoJson(atlasLand.land) : null), [atlasLand])
  // The northern and page 8 extents are the drawing's own shapes, with nothing past its frame.
  const drawnAreas = liveHatchAreas(props.coverage, filter)
  const inkSettings = useMemo((): LiveInkSettings => {
    const coastal = props.coverage === 'coastal' || props.coverage === 'northern'
    return {
      areasKey: `${props.coverage}:${JSON.stringify(filter)}`,
      land: filter,
      coverage:
        props.coverage === 'province'
          ? null
          : { atlas: coastal, extra: (drawnAreas.coverage ?? []).slice(coastal ? 1 : 0) as LngLatRings[] },
    }
  }, [props.coverage, filter, drawnAreas])
  const areas = useMemo(
    () =>
      atlas && atlasLand
        ? atlasHatchAreas(
            atlasLand.bc,
            inkSettings.coverage && [
              ...(inkSettings.coverage.atlas ? [atlas.coastal] : []),
              ...inkSettings.coverage.extra,
            ],
          )
        : drawnAreas,
    [atlas, atlasLand, inkSettings, drawnAreas],
  )
  const recipe = useMemo(
    () => liveRecipe(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the recipe follows these values, not the props object
    [props.hatchStyle, props.hatch, props.patchHatch, props.ridgeHatch],
  )
  const edge = props.hatchEdge ?? 'cut'
  const loadHatch = useCallback(
    (tile: GrowingTileId) =>
      ink!.make({ type: 'hatch', tile, settings: inkSettings, recipe, edge, relief: detail.shade }),
    [ink, inkSettings, recipe, edge, detail.shade],
  )
  const hatchVersion = JSON.stringify([inkSettings.areasKey, recipe, edge, detail.shade])
  const { trees, mountains, density } = detail
  const loadStamps = useCallback(
    (tile: GrowingTileId) =>
      ink!.make({
        type: 'stamps',
        tile,
        settings: inkSettings,
        options: { trees, mountains, treeDensity: density.trees },
        mountainDensity: density.mountains,
      }),
    [ink, inkSettings, trees, mountains, density.trees, density.mountains],
  )
  const stampVersion = JSON.stringify([filter, trees && density.trees, mountains && density.mountains])
  // The tiled hatch stays until the growing one has drawn the view, so the change never shows bare land.
  const [grown, setGrown] = useState(false)
  const growing = detail.hatch === 'grow' && !!ink
  const { onHatchStatus } = props
  const statusHandler = useRef(onHatchStatus)
  useEffect(() => {
    statusHandler.current = onHatchStatus
  })
  const onGrowing = useCallback((status: GrowingInkStatus) => {
    if (status.drawing === 0) setGrown(true)
    statusHandler.current?.(status)
  }, [])
  useEffect(() => {
    if (!growing) setGrown(false)
  }, [growing])
  useEffect(() => {
    if (inkError) statusHandler.current?.({ drawing: 0, error: inkError })
  }, [inkError])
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
  const names = useMemo(() => {
    if (!ink) return null
    const drawingZoom = liveDrawingZoom()
    const taken = pieces.filter((piece) => piece.layer === 'labels').map((piece) => piece.title.toLowerCase())
    const standing = pieces.map((piece) => ({
      lngLat: piece.lngLat,
      box: piece.box,
      scale: (zoom: number) => illustrationScale(piece.kind, zoom, drawingZoom),
    }))
    return namesGeoJson(ink.atlas, new Set(taken), standing, props.lettering, {
      names: density.names,
      mountains: density.mountains,
    })
  }, [ink, pieces, props.lettering, density.names, density.mountains])
  const families = useNameFamilies(props.lettering)
  const rivers = useMemo(() => riverOpacity(riverLevelsSooner(density.rivers)), [density.rivers])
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
        {shores &&
          // Widest first, each a line of ink with the sea's colour laid over all but its outer edge.
          COAST_LINES.flatMap(({ away, ink: colour }, i) =>
            [
              { key: `ink-${i}`, color: colour, width: coastWidth(away, 1.1) },
              { key: `sea-${i}`, color: MAP_PALETTE.ocean, width: coastWidth(away, -1.1) },
            ].map((line, k) => (
              <MapLineLayer
                key={line.key}
                data={shores}
                sourceKey="illustrated-shores"
                sourceTolerance={2}
                filter={COAST_FILTER}
                color={line.color}
                width={line.width}
                opacity={1}
                interactive={false}
                visible={detail.coast}
                layerOrder={-1 + (2 * i + k) / 10}
              />
            )),
          )}
        {(filtered || atlasLand) && (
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
        {!(growing && grown) && (
          <MapHatchLayer
            id={LIVE_HATCH_LAYER_ID}
            recipe={recipe}
            areas={growing ? drawnAreas : areas}
            edge={edge}
            layerOrder={2}
            visible={shown.hatching}
            onStatus={growing ? undefined : onHatchStatus}
          />
        )}
        {growing && (
          <MapGrowingInkLayer
            id={LIVE_GROWING_HATCH_LAYER_ID}
            marks="strokes"
            load={loadHatch}
            version={hatchVersion}
            color={recipe.color}
            layerOrder={2.1}
            visible={shown.hatching}
            onStatus={onGrowing}
          />
        )}
        {atlas && (
          <>
            <MapLineLayer
              data={atlas.rivers}
              sourceKey="illustrated-rivers"
              color={MAP_PALETTE.paper}
              width={riverWidth(2.4)}
              opacity={rivers}
              interactive={false}
              visible={detail.rivers}
              layerOrder={2.4}
            />
            <MapLineLayer
              data={atlas.rivers}
              sourceKey="illustrated-rivers"
              color="#A9C3C0"
              width={riverWidth(0)}
              opacity={rivers}
              interactive={false}
              visible={detail.rivers}
              layerOrder={2.5}
            />
          </>
        )}
        {ink && (
          <MapGrowingInkLayer
            id={LIVE_STAMPS_LAYER_ID}
            marks="stamps"
            load={loadStamps}
            version={stampVersion}
            sheet={ink.sheet}
            minLevel={3}
            layerOrder={3.5}
            visible={trees || mountains}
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
          visible={shown.roads && detail.connections}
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
          visible={shown.roads && detail.connections}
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
          visible={shown.roads && detail.highways}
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
          visible={shown.roads && detail.highways}
          layerOrder={7}
        />
        {names && <LiveNames data={names} families={families} visible={detail.names} layerOrder={8} />}
        <LiveIllustrations pieces={pieces} symbols={shown.symbols} labels={shown.labels} />
        <FitFrame bounds={frame} />
        {props.legend && (
          <LiveLegend
            pieces={pieces}
            hatchColor={recipe.color}
            areas={areas}
            hatchLabel={props.coverage === 'province' ? 'Forest' : 'Rainforest'}
            families={families}
            frame={frame}
            symbols={shown.symbols}
            {...props.legend}
          />
        )}
      </Map>
    </div>
  )
}
