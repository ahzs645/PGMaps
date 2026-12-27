import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { LngLat, type Map as MapLibreMap, type StyleSpecification } from 'maplibre-gl'
import { useTerrainFraming, type FramingSubject } from '@/components/map/useTerrainFraming'
import { Map as MapView, MapLayersControl, useMap } from '@/components/ui/map'
import { MapControls } from '@/components/ui/map-controls'
import { MapFillLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFetchData } from '@/hooks/useFetchData'
import type { GroundPoint, ScreenInsets } from '@/lib/geo/terrainFraming'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { TREE_CREDIT } from './SkiForest'
import { SkiMapLayers } from './SkiMapLayers'
import { trailPictureUrl } from './hills'
import { skiLook } from './looks'
import type { DrawnRoute } from './routePlan'
import type { RunReport } from './runReport'
import type { BoundarySign, TreeSource } from './skiDestinations'
import { AREA_COLORS, LIFT_COLOR, ratingColor, UNRATED_COLOR, type Rating, type SkiHill, type SkiItem } from './skiHill'
import {
  areaOnPicture,
  hiddenLines,
  hillOnPicture,
  itemsOnPicture,
  legendHill,
  looking,
  pageBands,
  pictureCorners,
  pictureFor,
  pictureMiddle,
  pictureShows,
  placesOnPicture,
  routeOnPicture,
  TRAIL_MAP_VERSION,
  withinPicture,
  type PictureStyle,
  type TrailMap,
  type TrailPicture,
} from './trailMap'

const MOST_ZOOM = 16.5
/** For the groomed snow, which the picture has painted already. */
const PALETTE = skiLook(null).palette
const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const GLYPHS = 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf'

/** A decoded picture, held until the next one has arrived: the lines never lie over another picture's ground. */
function usePicture(picture: TrailPicture | null, style: PictureStyle) {
  const [shown, setShown] = useState<{ picture: TrailPicture; style: PictureStyle; image: HTMLImageElement } | null>(
    null,
  )
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const url = picture && trailPictureUrl(picture.images[style])
  useEffect(() => {
    if (!picture || !url) return
    let gone = false
    const image = new Image()
    image.src = url
    image.decode().then(
      () => {
        if (gone) return
        setFailed(null)
        setShown({ picture, style, image })
      },
      () => {
        if (!gone) setFailed(url)
      },
    )
    return () => {
      gone = true
    }
  }, [picture, style, url, tries])
  return {
    shown,
    failed: failed !== null && failed === url,
    retry: () => {
      setFailed(null)
      setTries(tries + 1)
    },
  }
}

const RATING_COLOR = [
  'match',
  ['get', 'rating'],
  ...(['easy', 'intermediate', 'advanced', 'expert'] as const).flatMap((id) => [id, ratingColor(id)]),
  'lift',
  LIFT_COLOR,
  UNRATED_COLOR,
]

/** One picture and everything on it. Mounted anew for each picture, so the camera starts from that picture's own view. */
function Picture({
  picture,
  image,
  style,
  colors,
  hill,
  items,
  selected,
  cursor,
  route,
  isMobile,
  margin,
  treeSource,
  ...layers
}: {
  picture: TrailPicture
  image: HTMLImageElement
  style: PictureStyle
  colors: TrailMap['colors']
  hill: SkiHill
  items: readonly SkiItem[]
  selected: SkiItem | null
  /** On the ground, as the profile marks it. */
  cursor: [number, number] | null
  route: DrawnRoute | null
  isMobile: boolean
  margin: ScreenInsets
  treeSource: TreeSource
  report: RunReport | null
  boundarySign: BoundarySign
  ratings: ReadonlySet<Rating>
  onSelect: (id: string | null) => void
}) {
  const { map, isLoaded } = useMap()
  const onPicture = useMemo(() => hillOnPicture(hill, picture), [hill, picture])
  const placed = useMemo(() => itemsOnPicture(items, onPicture, picture), [items, onPicture, picture])
  const place = useMemo(() => placesOnPicture(hill, picture), [hill, picture])
  const drawnRoute = useMemo(() => routeOnPicture(route, place), [route, place])
  const hidden = useMemo(() => hiddenLines(hill, picture), [hill, picture])
  const chosen = placed.find((item) => item.id === selected?.id) ?? null
  const area = useMemo(
    () => areaOnPicture(picture, selected?.type === 'area' ? selected.id : null) ?? NOTHING,
    [picture, selected],
  )
  const page = useMemo(() => pageBands(picture, colors[style]), [picture, colors, style])
  const mark = cursor && place(cursor, selected?.id)

  useEffect(() => {
    if (!map || !isLoaded) return
    map.setTransformConstrain((center, zoom) => {
      const box = map.getContainer()
      const { top = 0, bottom = 0 } = map.getPadding()
      const kept = withinPicture(picture, center, zoom, {
        width: box.clientWidth,
        height: box.clientHeight - top - bottom,
        // A card over the map's foot needs room to lift the lowest run clear of it.
        slack: isMobile ? 0.5 : 0.12,
        maxZoom: MOST_ZOOM,
      })
      return { center: new LngLat(kept.center.lng, kept.center.lat), zoom: kept.zoom }
    })
    return () => {
      map.setTransformConstrain(null)
    }
  }, [map, isLoaded, picture, isMobile])

  const home = useMemo<FramingSubject>(
    () => ({ key: picture.id, points: pictureMiddle(picture, isMobile ? 0.55 : 1), bearing: 0, pitch: 0 }),
    [picture, isMobile],
  )
  const subject = useMemo<FramingSubject | null>(() => {
    // The page is flat: a run's own heights would only move the camera.
    const flat = (points: readonly GroundPoint[]) => points.map(([x, y]): GroundPoint => [x, y, 0])
    const view = { bearing: 0, pitch: 0, maxZoom: 15.5 }
    if (chosen) return { key: chosen.id, points: flat(chosen.points), ...view }
    const line = drawnRoute?.line ?? []
    return line.length > 1 && !selected ? { key: `route:${line[0]}:${line.length}`, points: flat(line), ...view } : null
  }, [chosen, selected, drawnRoute])
  useTerrainFraming({ home, subject, flat: true, exaggeration: 1, margin })

  return (
    <>
      <MapFillLayer data={page} fillColor={['get', 'color']} fillOpacity={1} lineWidth={0} interactive={false} />
      <MapImageLayer
        image={image}
        coordinates={pictureCorners(picture)}
        opacity={1}
        attribution={`${MAPTERHORN_DEM.attribution} | ${TREE_CREDIT[treeSource]}`}
      />
      <MapLineLayer
        data={hidden}
        color={RATING_COLOR}
        width={2.4}
        opacity={0.55}
        dashArray={[0.1, 2.2]}
        interactive={false}
      />
      <MapFillLayer
        data={area}
        fillColor={AREA_COLORS.glade}
        fillOpacity={0.35}
        lineColor={AREA_COLORS.glade}
        lineWidth={2}
        lineOpacity={0.9}
        interactive={false}
      />
      <SkiMapLayers
        {...layers}
        hill={onPicture}
        items={placed}
        selected={chosen}
        winter={false}
        palette={PALETTE}
        cursor={mark}
        route={drawnRoute}
        onPick={null}
      />
    </>
  )
}

/** Only ever seen from in front: a trail map has one way up. */
function keepUpright(map: MapLibreMap) {
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()
}

/**
 * The hill's painted trail map (`docs/ski-hills.md`, **The trail map**), in the place of the ground map. The lines, names
 * and signs are the ground map's own layers, moved onto the picture.
 */
export function TrailMapView({
  url,
  hill,
  items,
  selected,
  style,
  glyphs = GLYPHS,
  controls,
  options,
  legend,
  deferResize,
  isMobile,
  children,
  ...rest
}: Omit<ComponentProps<typeof Picture>, 'picture' | 'image' | 'colors'> & {
  url: string
  /** The street map's font server, which the page has already read. */
  glyphs?: StyleSpecification['glyphs']
  /** The way back to the ground map. */
  controls: ReactNode
  /** The Layers panel's choices. */
  options: ReactNode
  /** Given the way the picture looks and what of the hill is on it. */
  legend: (facing: string, shown: SkiHill) => ReactNode
  deferResize: boolean
  children: ReactNode
}) {
  const { data, error, retry } = useFetchData<TrailMap>(url)
  const map = data?.version === TRAIL_MAP_VERSION ? data : null
  const id = selected?.id ?? null
  // Which picture is open, and the choice it was opened for: a new choice opens the picture that shows it best.
  const [open, setOpen] = useState<{ id: TrailPicture['id']; item: string | null }>({ id: 'hill', item: null })
  const wanted = map && (open.item === id ? open.id : pictureFor(map, id, open.id))
  if (wanted && (open.item !== id || open.id !== wanted)) setOpen({ id: wanted, item: id })
  const picture = map?.pictures.find((each) => each.id === wanted) ?? null
  const { shown, failed, retry: again } = usePicture(picture, style)

  const [firstGlyphs] = useState(glyphs)
  const styles = useMemo(() => {
    const blank: StyleSpecification = { version: 8, glyphs: firstGlyphs, sources: {}, layers: [] }
    return { light: blank, dark: blank }
  }, [firstGlyphs])

  if (error || failed || (data && !map))
    return (
      <div className="flex h-full items-center justify-center p-6">
        <InlineAlert tone="error" title="Could not load the trail map">
          <p className="mb-2">{error ?? 'The picture did not load.'}</p>
          <Button size="sm" variant="outline" onClick={error ? retry : again}>
            Try again
          </Button>
        </InlineAlert>
      </div>
    )
  const lost = shown && selected && !pictureShows(shown.picture, selected)
  return (
    <div className="h-full" data-testid="ski-trail-map" data-picture={shown?.picture.id}>
      <MapView
        styles={styles}
        theme="light"
        center={[0, 0]}
        zoom={13.5}
        minZoom={8}
        maxZoom={MOST_ZOOM}
        maxPitch={0}
        dragRotate={false}
        pitchWithRotate={false}
        touchPitch={false}
        onMapCreate={keepUpright}
        deferResize={deferResize}
        essentials={false}
        loading={!shown}
        controls={
          <MapControls position="top-right" showZoom={!isMobile}>
            {controls}
            <MapLayersControl>{options}</MapLayersControl>
          </MapControls>
        }
      >
        {shown && map && (
          <Picture
            key={shown.picture.id}
            picture={shown.picture}
            image={shown.image}
            style={shown.style}
            colors={map.colors}
            hill={hill}
            items={items}
            selected={selected}
            isMobile={isMobile}
            {...rest}
          />
        )}
        {map && map.pictures.length > 1 && (
          <div className="absolute left-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_3.75rem)] z-10 w-64 max-w-[calc(100%-5rem)] rounded-md bg-background shadow-sm md:left-1/2 md:top-2 md:-translate-x-1/2">
            <SegmentedControl
              label="Picture"
              options={map.pictures.map((each) => ({
                value: each.id,
                label: each.id === 'hill' ? 'Whole hill' : 'Closer look',
              }))}
              value={wanted ?? 'hill'}
              onChange={(next) => setOpen({ id: next, item: id })}
            />
          </div>
        )}
        {lost && (
          <p
            role="status"
            className="absolute bottom-10 left-1/2 z-10 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-md border border-border bg-background px-3 py-1.5 text-sm shadow-sm"
          >
            {selected.title} is out of sight in this picture
          </p>
        )}
        {shown && legend(looking(shown.picture.bearing), legendHill(hill, shown.picture))}
        {children}
      </MapView>
    </div>
  )
}
