import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { LngLat, type Map as MapLibreMap, type StyleSpecification } from 'maplibre-gl'
import { useTerrainFraming, type FramingSubject } from '@/components/map/useTerrainFraming'
import { Map as MapView, MapLayersControl, useMap } from '@/components/ui/map'
import { MapControls } from '@/components/ui/map-controls'
import { MapCircleLayer, MapFillLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { useFetchData } from '@/hooks/useFetchData'
import type { GroundPoint, ScreenInsets } from '@/lib/geo/terrainFraming'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { PosterSave } from './poster/PosterSave'
import { usePoster, type PosterSource } from './poster/usePoster'
import { TREE_CREDIT } from './SkiForest'
import { SkiMapLayers } from './SkiMapLayers'
import { trailPictureUrl } from './hills'
import { skiLook } from './looks'
import type { DrawnRoute } from './routePlan'
import type { RunReport } from './runReport'
import type { BoundarySign, TreeSource } from './skiDestinations'
import {
  AREA_COLORS,
  LIFT_COLOR,
  ratingColor,
  ROUTE_COLOR,
  UNRATED_COLOR,
  type Rating,
  type SkiHill,
  type SkiItem,
} from './skiHill'
import {
  areaOnPicture,
  chosenLines,
  copyFor,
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
  pressLines,
  routeOnPicture,
  TRAIL_MAP_VERSION,
  WAYS,
  wholePicture,
  withinPicture,
  type PictureStyle,
  type TrailMap,
  type TrailPicture,
} from './trailMap'

const MOST_ZOOM = 16.5
/** For the groomed snow, which the picture has painted already. */
const PALETTE = skiLook(null).palette
const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
/** The page's own layers bring this credit; a poster has its lines in the picture. */
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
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

/** A poster draws its own lines and names, so only what is chosen, planned or marked goes over it. */
function PosterMarks({
  picture,
  items,
  chosen,
  route,
  mark,
  onSelect,
}: {
  picture: TrailPicture
  items: readonly SkiItem[]
  chosen: SkiItem | null
  route: DrawnRoute | null
  mark: [number, number] | null
  onSelect: (id: string | null) => void
}) {
  const press = useMemo(() => pressLines(picture, items), [picture, items])
  const lit = useMemo(() => chosenLines(picture, chosen), [picture, chosen])
  const path = useMemo<GeoJSON.FeatureCollection>(
    () =>
      route && route.line.length > 1
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { id: 'route' },
                geometry: { type: 'LineString', coordinates: route.line.map(([x, y]) => [x, y]) },
              },
            ],
          }
        : NOTHING,
    [route],
  )
  const dot = useMemo<GeoJSON.FeatureCollection>(
    () =>
      mark
        ? {
            type: 'FeatureCollection',
            features: [{ type: 'Feature', properties: { id: 'mark' }, geometry: { type: 'Point', coordinates: mark } }],
          }
        : NOTHING,
    [mark],
  )
  return (
    <>
      <MapLineLayer data={lit} color="#ffb300" width={13} opacity={0.6} interactive={false} />
      <MapLineLayer data={path} color={ROUTE_COLOR} width={5} opacity={0.8} interactive={false} />
      <MapLineLayer
        data={press}
        color="#000"
        width={16}
        opacity={0}
        onFeatureClick={(id) => onSelect(id === null ? null : String(id))}
      />
      <MapCircleLayer data={dot} color="#fff" radius={6} strokeColor="#16202b" strokeWidth={3} />
    </>
  )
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
  image: HTMLImageElement | ImageBitmap[]
  colors: { sky: string; foot: string }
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
  const poster = picture.id === 'poster'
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
  const page = useMemo(() => pageBands(picture, colors), [picture, colors])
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
        whole: poster,
      })
      return { center: new LngLat(kept.center.lng, kept.center.lat), zoom: kept.zoom }
    })
    return () => {
      map.setTransformConstrain(null)
    }
  }, [map, isLoaded, picture, isMobile, poster])

  // A picture drawn far smaller than it is breaks up, so a poster has smaller copies for it.
  const [copy, setCopy] = useState(2)
  useEffect(() => {
    if (!map || !isLoaded || !Array.isArray(image)) return
    const pick = () =>
      setCopy(copyFor(picture, map.getZoom(), image[0].width / picture.w, window.devicePixelRatio || 1, image.length))
    pick()
    map.on('zoom', pick)
    return () => {
      map.off('zoom', pick)
    }
  }, [map, isLoaded, image, picture])

  const home = useMemo<FramingSubject>(
    () => ({
      key: picture.id,
      points: poster ? wholePicture(picture, isMobile ? 0.14 : 0) : pictureMiddle(picture, isMobile ? 0.55 : 1),
      bearing: 0,
      pitch: 0,
    }),
    [picture, isMobile, poster],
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
      <MapFillLayer
        data={poster ? NOTHING : page}
        fillColor={['get', 'color']}
        fillOpacity={1}
        lineWidth={0}
        interactive={false}
      />
      <MapImageLayer
        image={Array.isArray(image) ? (image[copy] ?? image[0]) : image}
        coordinates={pictureCorners(picture)}
        opacity={1}
        attribution={`${poster ? `${OSM_CREDIT} | ` : ''}${MAPTERHORN_DEM.attribution} | ${TREE_CREDIT[treeSource]}`}
      />
      <MapLineLayer
        data={poster ? NOTHING : hidden}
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
      {poster ? (
        <PosterMarks
          picture={picture}
          items={placed}
          chosen={chosen}
          route={drawnRoute}
          mark={mark}
          onSelect={layers.onSelect}
        />
      ) : (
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
      )}
    </>
  )
}

const PICTURE_NAMES: Record<TrailPicture['id'], string> = {
  hill: 'Whole hill',
  closer: 'Closer look',
  poster: 'Poster',
}
/** What the page goes on in round a poster. */
const POSTER_PAGE = { sky: '#2f78bd', foot: '#f3f6f9' }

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
  posterSource,
  posterOpen,
  onPoster,
  children,
  ...rest
}: Omit<ComponentProps<typeof Picture>, 'picture' | 'image' | 'colors'> & {
  url: string
  style: PictureStyle
  posterSource: PosterSource
  /** Whether the poster is asked for; the address holds it. */
  posterOpen: boolean
  onPoster: (open: boolean) => void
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
  const baked = usePicture(posterOpen ? null : picture, style)
  const { failed, retry: again } = baked
  const [way, setWay] = useState('best')
  // Sharp enough to print and to read when enlarged; a phone has neither the memory nor the screen for it.
  const poster = usePoster(posterSource, posterOpen, way === 'best' ? null : Number(way), isMobile ? 1 : 1.5)
  const posterPicture = useMemo<TrailPicture | null>(
    () => poster.poster && { ...poster.poster.picture, id: 'poster', images: { painted: '', simple: '' } },
    [poster.poster],
  )
  const shown = posterOpen
    ? posterPicture && poster.poster && { picture: posterPicture, image: poster.poster.images, colors: POSTER_PAGE }
    : map && baked.shown && { ...baked.shown, colors: map.colors[baked.shown.style] }
  const [firstGlyphs] = useState(glyphs)
  const styles = useMemo(() => {
    const blank: StyleSpecification = { version: 8, glyphs: firstGlyphs, sources: {}, layers: [] }
    return { light: blank, dark: blank }
  }, [firstGlyphs])

  if (!posterOpen && (error || failed || (data && !map)))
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
  const lost = shown && (!posterOpen || poster.ready) && selected && !pictureShows(shown.picture, selected)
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
        loading={!shown && !posterOpen}
        controls={
          <MapControls position="top-right" showZoom={!isMobile}>
            {controls}
            <MapLayersControl>{options}</MapLayersControl>
          </MapControls>
        }
      >
        {shown && (
          <Picture
            key={`${shown.picture.id}:${shown.picture.bearing}`}
            picture={shown.picture}
            image={shown.image}
            colors={shown.colors}
            hill={hill}
            items={items}
            selected={selected}
            isMobile={isMobile}
            {...rest}
          />
        )}
        {map && (
          <div className="absolute left-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_3.75rem)] z-10 max-w-[calc(100%-5rem)] space-y-1.5 md:left-auto md:right-14 md:top-2">
            <div className="w-72 max-w-full rounded-md bg-background shadow-sm">
              <SegmentedControl
                label="Picture"
                options={[
                  ...map.pictures.map(({ id: each }) => ({ value: each, label: PICTURE_NAMES[each] })),
                  { value: 'poster' as const, label: PICTURE_NAMES.poster },
                ]}
                value={posterOpen ? 'poster' : (wanted ?? 'hill')}
                onChange={(next) => {
                  onPoster(next === 'poster')
                  if (next !== 'poster') setOpen({ id: next, item: id })
                }}
              />
            </div>
            {posterOpen && (
              <div className="flex w-72 max-w-full gap-1.5">
                <div className="min-w-0 flex-1 rounded-md bg-background shadow-sm">
                  <StyledSelect aria-label="Look from" value={way} onChange={(event) => setWay(event.target.value)}>
                    <option value="best">Best view</option>
                    {WAYS.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </StyledSelect>
                </div>
                <PosterSave poster={poster.ready ? poster.poster : null} hillId={hill.id} title={posterSource.name} />
              </div>
            )}
          </div>
        )}
        {posterOpen && poster.ready && !!poster.poster?.unnamed.length && !selected && (
          <p className="absolute bottom-10 left-1/2 z-10 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-md bg-background px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
            No room to name {poster.poster.unnamed.join(', ')}. Press a run for its name.
          </p>
        )}
        {posterOpen && !poster.ready && (
          <div
            role={poster.error ? 'alert' : 'status'}
            data-testid="ski-poster-status"
            className="absolute left-1/2 top-1/2 z-10 w-72 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-md border border-border bg-background p-4 text-center text-sm shadow-md"
          >
            <p className="font-medium">{poster.error ? 'Could not paint the poster' : 'Painting the poster'}</p>
            <p className="mt-1 text-muted-foreground">{poster.error ?? `${poster.stage}…`}</p>
            {poster.error && (
              <Button size="sm" variant="outline" className="mt-3" onClick={poster.retry}>
                Try again
              </Button>
            )}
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
        {shown && !posterOpen && legend(looking(shown.picture.bearing), legendHill(hill, shown.picture))}
        {children}
      </MapView>
    </div>
  )
}
