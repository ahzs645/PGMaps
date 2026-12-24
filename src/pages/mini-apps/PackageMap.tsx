import { type Dispatch, type SetStateAction, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Download, Eye, EyeOff, Info, Layers, Scan } from 'lucide-react'
import type { LayerSpecification, MapMouseEvent, StyleSpecification } from 'maplibre-gl'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { MapTableBridge } from '@/components/map/useMapTable'
import { CheckboxField } from '@/components/ui/form-field'
import { StyledSelect } from '@/components/ui/styled-select'
import type { SavedMiniMap } from './library'
import { Button } from '@/components/ui/button'
import { Map, MapMarker, MarkerContent, MapPopup, MapScaleBar, useMap, type MapRef } from '@/components/ui/map'
import { LegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { downloadBlob } from '@/lib/download'
import { formatBytes, formatNumber } from '@/lib/format'
import {
  miniMapCamera,
  switchMiniMapView,
  type MiniMapView,
  miniMapLocationWait,
  initialHidden,
  miniAppLegend,
  miniAppPaint,
  toggleMiniAppLayer,
} from '@/lib/mapApps/miniApp'
import { miniMapSummary } from '@/lib/mapApps/miniMapPresentation'
import {
  ratingChoices,
  darkTrailEdge,
  miniMapColour,
  miniMapLineLabel,
  trailLegend,
  type TrailKeySection,
  miniMapRatingColour,
  miniMapRowColour,
  trailSelectionWidth,
  trailHighlight,
} from '@/lib/mapApps/miniMapStyle'
import { type HikingGroups, miniMapRowDetails, miniMapRowTitle, type MiniMapRow } from '@/lib/mapApps/miniMapIndex'
import { useLoopPlanner } from '@/components/map/useLoopPlanner'
import { loopBounds, tappedPlace, type Place, type PlaceRole } from '@/lib/mapApps/loopSuggestion'
import { locateHiker, LoopPlan, LoopLine, LoopBar } from './LoopPlan'
import { usePackageFeatures } from './PackageFeatures'
import { Atom } from 'effect/reactivity'
import { ratingLabel, ratingNote, type RatingId } from '@/lib/mapApps/trailRatings'
import { terrainTarget, terrainGroups, withTerrain, type TerrainCache } from '@/lib/mapApps/trailTerrain'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { ActionMenu } from '@/components/ui/action-menu'
import {
  mapPickKey,
  miniMapHits,
  tapSelection,
  trailChooser,
  type MapSelection,
  type MapPick,
} from '@/lib/mapApps/miniMapSelection'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useTrailCursor, useTrailMarkers, type TrailCursor } from '@/components/map/useTrailCursor'
import type { TrailTrace } from '@/lib/mapApps/trailTerrain'
import { ParkingDetails } from './ParkingDetails'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { isParking, parkingIcon, parkingLayout, parkingZoom } from '@/lib/mapApps/miniMapParking'
import { TrailSheet } from './TrailSheet'
import { originalTrailLines, registerTiles } from './tiles'
import { terrainAtom, type OpenedMap } from './state/web'

const source = 'mini-app'
const layerId = (id: string) => 'mini-app-' + id
const edgeId = (id: string) => 'mini-edge-' + id
const labelId = (id: string) => 'mini-label-' + id
// MapLibre can still have a previous tile's paint bindings in flight. A point
// highlight must never reuse the ID of a line highlight, or vice versa.
const selectionId = (id: string) => 'mini-selected-' + id
const plain = (color: string): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': color } }],
})
const fallback = { light: plain('#e7eeeb'), dark: plain('#202a32') }
const shapes = { line: 'line', polygon: 'square', point: 'circle' } as const
const types = { line: 'line', polygon: 'fill', point: 'circle' } as const
const fit = { padding: 42, maxZoom: 16 }
type Pick = MapPick & { longitude: number; latitude: number }
interface LayerProps {
  rating: RatingId
  setRating: (id: RatingId) => void
  previewingLoop: boolean
  onLoopTap(point: [number, number], zoom: number): boolean
  /** Set while the next tap picks a start or destination. */
  placing: boolean
  onPlace(place: Place): void
  onPlanFrom?: (role: PlaceRole, place: Place) => void
  app: OpenedMap
  hiking?: HikingGroups
  hidden: string[]
  setHidden: (hidden: string[]) => void
  pick?: Pick
  setSelection: Dispatch<SetStateAction<MapSelection<Pick> | undefined>>
}

// Use the street style's own server font while it is underneath an imagery
// layer. A tile-free fallback has no glyph server, so MapLibre draws locally.
function labelFont(map: MapRef) {
  if (!map.getGlyphs()) return ['sans-serif']
  const fonts = map.getStyle().layers.flatMap((layer) => {
    if (layer.type !== 'symbol') return []
    const font = layer.layout?.['text-font']
    return Array.isArray(font) && font.every((value) => typeof value === 'string') ? [font as string[]] : []
  })
  return fonts.find((stack) => stack.some((name) => /bold/i.test(name))) ?? fonts[0]
}

function TrailMarkers({ trace, controller, color }: { trace: TrailTrace; controller: TrailCursor; color: string }) {
  const { start, finish, point, reading } = useTrailMarkers(trace, controller)
  return (
    <>
      <MapMarker longitude={start[0]} latitude={start[1]} className="pointer-events-none">
        <MarkerContent>
          <span
            role="img"
            aria-label="Trail start"
            className="block size-3.5 rounded-full border-2 border-white bg-green-600 shadow-md"
          />
        </MarkerContent>
      </MapMarker>
      <MapMarker longitude={finish[0]} latitude={finish[1]} className="pointer-events-none">
        <MarkerContent>
          <span
            role="img"
            aria-label="Trail finish"
            className="block size-3.5 rounded-[3px] border-2 border-white bg-red-600 shadow-md"
          />
        </MarkerContent>
      </MapMarker>
      {point && reading && (
        <MapMarker longitude={point[0]} latitude={point[1]} className="pointer-events-none z-10" subpixelPositioning>
          <MarkerContent>
            <span
              role="img"
              aria-label="Trail profile position"
              className="block size-4 rounded-full border-[3px] border-white shadow-md ring-2 ring-black/25"
              style={{ backgroundColor: color }}
            />
            <div className="absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 gap-3 whitespace-nowrap rounded-xl bg-zinc-950/90 px-3 py-1.5 text-center text-sm font-semibold text-white shadow-md tabular-nums">
              {reading.elevation && (
                <div>
                  {reading.elevation}
                  <span className="block text-[10px] font-normal text-zinc-200">Elevation</span>
                </div>
              )}
              <div>
                {reading.distance}
                <span className="block text-[10px] font-normal text-zinc-200">Distance</span>
              </div>
            </div>
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}

// The panel unmounts this key while collapsed. A camera move can finish
// before local tiles arrive, so refresh again when the source settles.
function VisibleRatings({ ratings }: { ratings: ReturnType<typeof trailLegend> }) {
  const { map, isLoaded } = useMap()
  const [sections, setSections] = useState<TrailKeySection[]>([])
  useEffect(() => {
    if (!map || !isLoaded || !ratings.layerIds.length) return
    const layers = ratings.layerIds.map(layerId)
    const refresh = () => {
      if (layers.every((id) => map.getLayer(id))) setSections(ratings.inView(map.queryRenderedFeatures({ layers })))
    }
    refresh()
    map.on('moveend', refresh)
    map.on('idle', refresh)
    return () => {
      map.off('moveend', refresh)
      map.off('idle', refresh)
    }
  }, [map, isLoaded, ratings])
  return sections.map(({ title, items }) => (
    <MapLegendSection key={title} title={!ratings.choose || title !== ratings.title ? title : undefined}>
      {items.map((item) => (
        <LegendItem key={item.label} label={item.label} color={item.color} swatchShape="line" />
      ))}
    </MapLegendSection>
  ))
}

function PackageLayers({
  previewingLoop,
  onLoopTap,
  placing,
  onPlace,
  onPlanFrom,
  app,
  hidden,
  setHidden,
  pick,
  setSelection,
  hiking,
  rating,
  setRating,
}: LayerProps) {
  const { map, isLoaded } = useMap()
  const pickLoop = useEffectEvent(onLoopTap)
  const pickPlace = useEffectEvent((place: () => Place) => {
    if (placing) onPlace(place())
    return placing
  })
  const { manifest, tiles } = app
  const [labels, setLabels] = useState(true)
  const ratings = useMemo(() => trailLegend(manifest, hiking, rating, hidden), [manifest, hiking, rating, hidden])
  const { single, choose: canChoose, choices } = ratings
  function toggleLayer(id: string) {
    if (pick?.layer === id) setSelection(undefined)
    setHidden(toggleMiniAppLayer(hidden, id))
  }
  const [failed, setFailed] = useState(false)
  const [zoomIn, setZoomIn] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    const protocol = registerTiles(tiles.archive, () => setFailed(true))
    map.addSource(source, {
      type: 'vector',
      tiles: [protocol.template],
      minzoom: tiles.minZoom,
      maxzoom: tiles.maxZoom,
      bounds: [...manifest.bounds],
    })
    const parking = manifest.layers.some(isParking)
    const sprite = parking ? parkingIcon() : undefined
    const restoreParking = ({ id }: { id: string }) => {
      if (sprite && id === parkingLayout['icon-image'] && !map.hasImage(id))
        addSymbolImage(map, { id, image: { ...sprite, data: new Uint8ClampedArray(sprite.data) }, pixelRatio: 1 })
    }
    if (parking) {
      restoreParking({ id: parkingLayout['icon-image'] })
      map.on('styleimagemissing', restoreParking)
    }
    const ids = manifest.layers.map((layer) => layerId(layer.id))
    for (const layer of manifest.layers) {
      const edge = darkTrailEdge(layer)
      if (edge)
        map.addLayer({
          id: edgeId(layer.id),
          source,
          'source-layer': layer.id,
          type: 'line',
          ...edge,
        } as LayerSpecification)
    }
    for (const layer of manifest.layers) {
      if (isParking(layer)) {
        map.addLayer({
          id: layerId(layer.id),
          source,
          'source-layer': layer.id,
          type: 'symbol',
          minzoom: parkingZoom,
          layout: parkingLayout,
        } as LayerSpecification)
        continue
      }
      map.addLayer({
        id: layerId(layer.id),
        source,
        'source-layer': layer.id,
        type: types[layer.geometry],
        paint: miniAppPaint(layer),
      } as LayerSpecification)
    }
    const font = labelFont(map)
    for (const layer of manifest.layers) {
      if (layer.geometry !== 'line') continue
      const label = miniMapLineLabel(layer)
      map.addLayer({
        id: labelId(layer.id),
        source,
        'source-layer': layer.id,
        type: 'symbol',
        ...label,
        layout: { ...label.layout, 'text-font': font ?? label.layout['text-font'] },
      })
    }
    function click({ point, lngLat, target, defaultPrevented }: MapMouseEvent) {
      if (defaultPrevented || target.getCanvasContainer().classList.contains('placing-field-vertex')) return
      const { x, y } = point
      const under = () =>
        target.queryRenderedFeatures(
          [
            [x - 7, y - 7],
            [x + 7, y + 7],
          ],
          { layers: ids },
        )
      if (pickPlace(() => tappedPlace(under(), manifest, [lngLat.lng, lngLat.lat]))) return
      if (pickLoop([lngLat.lng, lngLat.lat], target.getZoom())) return
      const items = miniMapHits(under(), manifest).map((row) => ({
        ...row,
        longitude: row.parking?.[0] ?? lngLat.lng,
        latitude: row.parking?.[1] ?? lngLat.lat,
      }))
      setSelection((current) => tapSelection(current, items))
    }
    const checkZoom = () => setZoomIn(map.getZoom() < tiles.minZoom)
    checkZoom()
    map.on('zoomend', checkZoom)
    map.on('click', click)
    return () => {
      map.off('zoomend', checkZoom)
      map.off('click', click)
      for (const layer of manifest.layers) {
        const edge = edgeId(layer.id)
        if (map.getLayer(edge)) map.removeLayer(edge)
        for (const suffix of ['', '-halo', '-rim']) {
          const selection = selectionId(layer.id) + suffix
          if (map.getLayer(selection)) map.removeLayer(selection)
        }
        const label = labelId(layer.id)
        if (layer.geometry === 'line' && map.getLayer(label)) map.removeLayer(label)
      }
      for (const id of ids) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(source)) map.removeSource(source)
      if (parking) map.off('styleimagemissing', restoreParking)
      if (parking && map.hasImage(parkingLayout['icon-image'])) map.removeImage(parkingLayout['icon-image'])
      protocol.unregister()
    }
  }, [manifest, tiles, map, isLoaded, setSelection])

  // Change both paints without rebuilding the local vector source.
  useEffect(() => {
    if (!map || !isLoaded) return
    for (const layer of manifest.layers) {
      if (layer.geometry !== 'line' || (!layer.hiking && !hiking?.has(layer.id))) continue
      const color = miniMapColour(layer, hiking, rating)
      map.setPaintProperty(layerId(layer.id), 'line-color', color)
      map.setPaintProperty(labelId(layer.id), 'text-color', color)
    }
  }, [map, isLoaded, hiking, manifest, rating])

  // Keep the source and its tile cache intact across every legend change.
  useEffect(() => {
    if (!map || !isLoaded) return
    for (const layer of manifest.layers) {
      const visible = !hidden.includes(layer.id)
      if (map.getLayer(edgeId(layer.id)))
        map.setLayoutProperty(
          edgeId(layer.id),
          'visibility',
          visible && (rating === 'source' || !choices.includes('source')) ? 'visible' : 'none',
        )
      map.setLayoutProperty(layerId(layer.id), 'visibility', visible ? 'visible' : 'none')
      if (layer.geometry === 'line')
        map.setLayoutProperty(labelId(layer.id), 'visibility', visible && labels ? 'visible' : 'none')
    }
  }, [map, isLoaded, manifest, hidden, labels, rating, choices])

  // The feature's MVT id is stable across clipped tiles and zoom levels. A
  // halo follows the complete feature even when the pick came from the table.
  useEffect(() => {
    if (!map || !isLoaded || pick?.id === undefined) return
    const layer = manifest.layers.find((l) => l.id === pick.layer)
    if (!layer) return
    const id = selectionId(layer.id)
    if (layer.geometry === 'line' && pick.trail) {
      const strokes = trailHighlight(miniMapRowColour(layer, pick, rating) ?? '#145aca')
      const before = manifest.layers.find((l) => l.geometry === 'line')
      for (const stroke of strokes) {
        map.addLayer(
          {
            id: id + stroke.suffix,
            source,
            'source-layer': layer.id,
            type: 'line',
            filter: ['==', ['id'], pick.id],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: stroke.paint,
          },
          before ? labelId(before.id) : undefined,
        )
      }
      return () => {
        for (const stroke of strokes) if (map.getLayer(id + stroke.suffix)) map.removeLayer(id + stroke.suffix)
      }
    }
    map.addLayer(
      {
        id,
        source,
        'source-layer': layer.id,
        filter: ['==', ['id'], pick.id],
        ...(layer.geometry === 'point'
          ? {
              type: 'circle',
              paint: {
                'circle-radius': isParking(layer) ? 16 : 10,
                'circle-color': '#145aca',
                'circle-opacity': isParking(layer) ? 0.32 : 0.6,
              },
            }
          : {
              type: 'line',
              paint: {
                'line-color': miniMapRowColour(layer, pick, rating) ?? '#145aca',
                'line-width': trailSelectionWidth,
                'line-opacity': 0.5,
              },
            }),
      },
      layerId(layer.id),
    )
    return () => {
      if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, manifest, pick, rating])

  return (
    <>
      <MapLegendPanel
        title="Legend"
        icon={<Layers className="size-4" />}
        collapsible
        defaultCollapsed={previewingLoop || 'mobile'}
        width="fit"
      >
        <MapLegendSection>
          {miniAppLegend(manifest, hidden, rating)
            .filter((l) => l.id !== single)
            .map((layer) => (
              <LegendItem
                key={layer.id}
                label={layer.label}
                title={layer.label}
                active={!layer.hidden}
                color={layer.color}
                swatchShape={layer.dashed ? 'dashed-line' : shapes[layer.geometry]}
                swatch={
                  layer.swatches?.length ? (
                    <span aria-hidden className={layer.dashed ? 'flex w-5 gap-px' : 'flex w-5'}>
                      {layer.swatches.map((item) => (
                        <span className="h-1 flex-1" key={item.label} style={{ backgroundColor: item.color }} />
                      ))}
                    </span>
                  ) : undefined
                }
                value={formatNumber(layer.count)}
                className="min-h-7 touch:min-h-9"
                onClick={() => toggleLayer(layer.id)}
              />
            ))}
        </MapLegendSection>
        {manifest.layers.some((l) => l.geometry === 'line') && (
          <CheckboxField
            className="mt-1 border-t pt-2"
            label="Line labels"
            checked={labels}
            onCheckedChange={setLabels}
          />
        )}
        {canChoose && (
          <div className="flex items-center justify-between gap-2 font-medium">
            {single ? (
              <Button
                size="sm"
                variant="ghost"
                className="-ml-2"
                aria-label="Show trails"
                aria-pressed={!hidden.includes(single)}
                onClick={() => toggleLayer(single)}
              >
                {hidden.includes(single) ? <EyeOff /> : <Eye />}
                {ratings.title}
              </Button>
            ) : (
              ratings.title
            )}
            <ActionMenu
              label="Trail colours"
              items={choices.map((id) => ({
                id,
                label: ratingLabel(id),
                description: ratingNote(id),
                radio: true,
                checked: rating === id,
                onSelect: () => setRating(id),
              }))}
            />
          </div>
        )}
        {!!ratings.layerIds.length && <VisibleRatings key={ratings.title} ratings={ratings} />}
      </MapLegendPanel>
      {pick && !pick.trail && (
        <MapPopup
          longitude={pick.longitude}
          latitude={pick.latitude}
          closeOnClick={false}
          closeButton
          onClose={() => setSelection(undefined)}
        >
          {isParking(manifest.layers.find((l) => l.id === pick.layer)) ? (
            <ParkingDetails key={mapPickKey(pick)} row={pick} onPlan={onPlanFrom} />
          ) : (
            <div className="max-h-[40dvh] max-w-[min(15rem,70vw)] space-y-1 overflow-y-auto break-words pr-4">
              <strong>{pick.name}</strong>
              <p className="text-xs">{miniMapRowDetails({ ...pick, source: '', quality: '' }, rating)}</p>
              {pick.source && <p className="text-xs text-muted-foreground">Source · {pick.source}</p>}
              {pick.quality && <p className="text-xs">Quality · {pick.quality}</p>}
            </div>
          )}
        </MapPopup>
      )}
      {zoomIn && !failed && (
        <p role="status" className="absolute left-2 top-2 z-10 max-w-[70%] rounded-lg bg-background p-2 text-sm">
          Zoom in to see the map layers.
        </p>
      )}
      {failed && (
        <p
          role="alert"
          className="absolute left-2 top-2 z-10 max-w-[70%] rounded-lg bg-background p-2 text-sm text-danger"
        >
          Some tiles could not be read. Try another copy of the ZIP.
        </p>
      )}
    </>
  )
}

export function PackageMap({
  app,
  close,
  maps,
  switching,
  switchError,
  onSwitch,
}: {
  app: OpenedMap
  close: () => void
  maps: SavedMiniMap[]
  switching: boolean
  switchError: string
  onSwitch(key: number, view: MiniMapView): void
}) {
  const { manifest, saved, zip } = app
  const map = useRef<MapRef>(null)
  const previous = switchMiniMapView(manifest.bounds, app.view)
  function switchTo(value: string) {
    const instance = map.current
    const key = Number(value)
    if (!instance || app.key === key || !maps.some((m) => m.key === key)) return
    stopLocating.current()
    const { lng, lat } = instance.getCenter()
    onSwitch(key, {
      center: [lng, lat],
      zoom: instance.getZoom(),
      bearing: instance.getBearing(),
      pitch: instance.getPitch(),
    })
  }
  const [plainMap, setPlainMap] = useState(false)
  const [position, setPosition] = useState<[number, number]>()
  const stopLocating = useRef<() => void>(() => {})
  const host = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState(() => initialHidden(manifest))
  const [selection, setSelection] = useState<MapSelection<Pick>>()
  const mobile = useIsMobile()
  const pick = selection?.items[selection.index]
  function select(row: MiniMapRow) {
    stopLocating.current()
    setHidden((old) => (old.includes(row.layer) ? toggleMiniAppLayer(old, row.layer) : old))
    const [west, south, east, north] = row.bounds
    const longitude = (west + east) / 2,
      latitude = (south + north) / 2
    setSelection({ items: [{ ...row, longitude, latitude, name: miniMapRowTitle(row, manifest) }], index: 0 })
    const instance = map.current
    if (!instance) return
    if (west === east && south === north) {
      instance.easeTo({ center: [longitude, latitude], zoom: 16, duration: 350 })
    } else {
      const padding = Math.min(
        64,
        Math.floor(Math.min(instance.getCanvas().clientHeight, instance.getCanvas().clientWidth) / 5),
      )
      instance.fitBounds(row.bounds, { padding, maxZoom: 16, duration: 350 })
    }
  }
  const [terrain, remember] = useState<TerrainCache>(() => new globalThis.Map())
  const [lookup, request] = useOwnedRun(terrainAtom)
  useEffect(() => {
    const target = terrainTarget(pick, terrain)
    if (!target || !pick) return
    request({
      ...target,
      onEstimate(estimate) {
        remember((old) => new globalThis.Map(old).set(estimate.id, estimate))
      },
      lines: async (step, signal) => {
        const originals = await originalTrailLines(app.tiles, target, [pick.longitude, pick.latitude], step, signal)
        if (originals.length) return originals
        return (
          map.current?.querySourceFeatures(source, {
            sourceLayer: target.layer,
            filter: ['==', ['id'], target.id],
          }) ?? []
        )
      },
    })
    return () => {
      request(Atom.Reset)
    }
  }, [pick, terrain, request, app.tiles])
  const [chosenRating, setRating] = useState<RatingId>()
  const recorded = useMemo(() => terrainGroups(app.hiking, terrain), [app.hiking, terrain])
  const choices = ratingChoices(manifest, recorded)
  const rating = chosenRating && choices.includes(chosenRating) ? chosenRating : (choices[0] ?? 'effort')
  const hiking = useMemo(() => terrainGroups(recorded, terrain, rating), [recorded, terrain, rating])
  const shown = useMemo(() => pick && withTerrain(pick, terrain), [pick, terrain])
  const getTiles = useMemo(() => () => app.tiles, [app.tiles])
  const planner = useLoopPlanner(manifest, hidden, getTiles, locateHiker, (loop) => {
    const instance = map.current
    if (!instance) return
    setSelection(undefined)
    const canvas = instance.getCanvas()
    const side = Math.min(42, Math.floor(canvas.clientWidth / 8), Math.floor(canvas.clientHeight / 8))
    const wide = canvas.clientWidth >= 800
    instance.fitBounds(loopBounds(loop), {
      // Reserve the bottom map controls and, on phones, the summary bar
      // that appears after the planner closes and resizes the canvas.
      padding: {
        left: side,
        right: wide ? 445 : Math.min(76, canvas.clientWidth / 4),
        top: side,
        bottom: Math.min(wide ? 92 : 154, canvas.clientHeight * 0.32),
      },
      duration: 350,
      maxZoom: 17,
    })
    if (!wide) return 'close'
  })
  const { controller, trace } = useTrailCursor(shown, !!selection?.reversed, getTiles, (bounds) => {
    // Preserve a crossing under the finger for repeated taps.
    const instance = map.current
    if (!instance || (selection?.items.length ?? 0) > 1) return
    const canvas = instance.getCanvas()
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    const side = Math.min(84, Math.floor(width * 0.22))
    const top = Math.min(98, Math.floor(height * 0.26))
    const bottom = mobile ? Math.round(Math.min(height * 0.66, window.innerHeight * 0.45 + 28)) : 52
    const right = side + (mobile ? 0 : Math.min(384, Math.floor(width * 0.56)))
    if (width - side - right < 60 || height - bottom - top < 50) return
    instance.fitBounds(bounds, { padding: { top, bottom, left: side, right }, duration: 320, maxZoom: 17 })
  })
  const { table, controls } = usePackageFeatures({
    app,
    hidden,
    selected: pick?.id,
    select,
    host,
    terrain,
    rating,
  })
  // Opening someone else's ZIP never requests a new permission. Show the full map
  // immediately, and abandon initial positioning on a gesture, fit or unmount.
  function locateOnOpen(instance: MapRef) {
    let stopped = false
    const stop = () => {
      stopped = true
    }
    stopLocating.current = stop
    const timer = window.setTimeout(stop, miniMapLocationWait)
    // MapLibre emits movestart during its initial container resize too.
    const container = instance.getContainer()
    container.addEventListener('pointerdown', stop)
    container.addEventListener('wheel', stop)
    container.addEventListener('keydown', stop)
    async function locate() {
      try {
        if (!navigator.geolocation || !navigator.permissions) return
        const permission = await navigator.permissions.query({ name: 'geolocation' })
        if (stopped || permission.state !== 'granted') return
        navigator.geolocation.getCurrentPosition(
          ({ coords, timestamp }) => {
            if (stopped) return
            const target = miniMapCamera(
              manifest.bounds,
              { lon: coords.longitude, lat: coords.latitude, at: timestamp, accuracyM: coords.accuracy },
              Date.now(),
            )
            if (!target) return
            setPosition(target.center)
            instance.jumpTo({ ...target, zoom: Math.max(target.zoom, app.tiles.minZoom) })
          },
          stop,
          { timeout: miniMapLocationWait, maximumAge: 0 },
        )
      } catch {
        // Some browsers expose geolocation but cannot query its permission.
      }
    }
    void locate()
    return () => {
      stop()
      window.clearTimeout(timer)
      container.removeEventListener('pointerdown', stop)
      container.removeEventListener('wheel', stop)
      container.removeEventListener('keydown', stop)
    }
  }
  return (
    <section
      data-mini-map-viewer
      aria-label="Mini map"
      className="flex h-full min-h-0 flex-col pt-[var(--pgmaps-toolbar-top)] md:pt-0"
    >
      <div className="flex items-center gap-1 border-b pgmaps-toolbar-inset pb-1 md:pt-1">
        <Button variant="ghost" size="icon" aria-label="Back to Mini maps" title="Back to Mini maps" onClick={close}>
          <ArrowLeft />
        </Button>
        {maps.length > 1 && maps.some((m) => m.key === app.key) ? (
          <div className="min-w-0 flex-1">
            <h1 className="sr-only">{manifest.title}</h1>
            <StyledSelect
              aria-label="Switch mini map"
              disabled={switching}
              value={app.key}
              onValueChange={switchTo}
              className="w-full max-w-xs min-w-0 border-0 bg-transparent px-1 font-semibold shadow-none"
            >
              {maps.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.title}
                </option>
              ))}
            </StyledSelect>
          </div>
        ) : (
          <h1 className="min-w-0 flex-1 truncate font-semibold">{manifest.title}</h1>
        )}
        {controls}
        {planner.available && <LoopPlan planner={planner} rating={rating} onOpen={() => stopLocating.current()} />}
        <Button
          size="icon"
          variant="ghost"
          aria-label="Fit map"
          title="Fit map"
          onClick={() => {
            stopLocating.current()
            map.current?.fitBounds([...manifest.bounds], fit)
          }}
        >
          <Scan />
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Map information and credits"
              title="Map information and credits"
            >
              <Info />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[60dvh] w-80 max-w-[90vw] space-y-3 overflow-y-auto break-words text-sm"
          >
            <strong>{manifest.title}</strong>
            <p className="text-xs text-muted-foreground">{miniMapSummary(manifest)}</p>
            <details>
              <summary className="cursor-pointer font-medium">Sources and credits</summary>
              <p className="mt-2">{manifest.description}</p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{manifest.attribution}</p>
            </details>
            <Button variant="outline" size="sm" onClick={() => downloadBlob(zip, manifest.id + '.pgmaps.zip')}>
              <Download /> Download ZIP · {formatBytes(zip.size)}
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      {!saved && (
        <p role="status" className="bg-muted px-4 py-2 text-sm">
          This map is open for this session only. The browser could not save a copy.
        </p>
      )}
      {(planner.placing ||
        (!planner.open && (planner.loop || planner.route || planner.noMatch || planner.picking))) && (
        <LoopBar planner={planner} />
      )}
      {plainMap && (
        <p role="status" className="bg-muted px-4 py-2 text-sm">
          The online basemap is unavailable. Showing package layers only.
        </p>
      )}
      {switchError && (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {switchError}
        </p>
      )}
      <div ref={host} className="relative min-h-0 flex-1">
        <MapSectionLayout sidebar={null} disableSidebar table={table}>
          <Map
            ref={map}
            deferResize={table.deferResize}
            onMapCreate={app.view ? undefined : locateOnOpen}
            {...(previous ?? { bounds: manifest.bounds })}
            fitBoundsOptions={fit}
            fallbackStyles={fallback}
            onStyleFallback={() => setPlainMap(true)}
          >
            <MapScaleBar />
            <MapTableBridge table={table} />
            <PackageLayers
              previewingLoop={!!planner.loop || !!planner.route}
              placing={!!planner.placing}
              onPlace={planner.place}
              onPlanFrom={
                planner.available
                  ? (role, place) => {
                      setSelection(undefined)
                      stopLocating.current()
                      if (role === 'start') planner.startAt(place)
                      else planner.goTo(place)
                    }
                  : undefined
              }
              onLoopTap={(point, zoom) => {
                if (!planner.open && !planner.loop && !planner.route && !planner.noMatch && !planner.picking)
                  return false
                const picked = planner.tap(point, zoom)
                if (picked) setSelection(undefined)
                return picked || planner.open || planner.picking
              }}
              rating={rating}
              setRating={setRating}
              app={app}
              hidden={hidden}
              setHidden={setHidden}
              pick={shown}
              setSelection={setSelection}
              hiking={hiking}
            />
            {trace && shown && (
              <TrailMarkers
                trace={trace}
                controller={controller}
                color={
                  miniMapRowColour(
                    manifest.layers.find((l) => l.id === shown.layer),
                    shown,
                    rating,
                  ) ?? '#145aca'
                }
              />
            )}
            <LoopLine planner={planner} />
            {position && (
              <MapMarker longitude={position[0]} latitude={position[1]}>
                <MarkerContent>
                  <span
                    role="img"
                    aria-label="Location at open"
                    className="block size-4 rounded-full border-2 border-white bg-blue-600 shadow ring-4 ring-blue-600/20"
                  />
                </MarkerContent>
              </MapMarker>
            )}
          </Map>
        </MapSectionLayout>
      </div>
      {shown?.trail && (
        <TrailSheet
          onScrub={controller.move}
          chooser={trailChooser(selection, manifest, hidden, setSelection)}
          routeKey={mapPickKey(shown)}
          reversed={!!selection?.reversed}
          reverse={() => setSelection((current) => current && { ...current, reversed: !current.reversed })}
          estimating={lookup.waiting}
          row={{
            ...shown,
            rating,
            trail: shown.trail,
            ratingColor: miniMapRatingColour(
              manifest.layers.find((layer) => layer.id === shown.layer),
              shown.difficulty,
            ),
          }}
          close={() => setSelection(undefined)}
        />
      )}
    </section>
  )
}
