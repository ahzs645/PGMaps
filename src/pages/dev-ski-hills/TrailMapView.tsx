import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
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
import { cn } from '@/lib/utils'
import type { GroundPoint, ScreenInsets } from '@/lib/geo/terrainFraming'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { PosterSave } from './poster/PosterSave'
import type { PosterLayout } from './poster/messages'
import { usePoster, type PosterSource } from './poster/usePoster'
import { TREE_CREDIT } from './SkiForest'
import { SkiMapLayers } from './SkiMapLayers'
import { BARE_MAP, LAYERS_BESIDE_BUTTON } from './mapControls'
import { SkiFloodlights } from './SkiFloodlights'
import { SkiPlaces } from './SkiPlaces'
import { SkiSnowfall } from './SkiSnowfall'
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
  paintingFor,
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
  type PictureLight,
  type PicturePainting,
  type PictureStyle,
  type TrailMap,
  type TrailPicture,
} from './trailMap'

const SkiMovingLifts = lazy(() => import('./SkiMovingLifts').then((m) => ({ default: m.SkiMovingLifts })))

const MOST_ZOOM = 16.5
/** For the groomed snow, which the picture has painted already. */
const PALETTE = skiLook(null).palette
const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
/** The page's own layers bring this credit; a poster has its lines in the picture. */
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const GLYPHS = 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf'

/** What a picture is of: the hill as it is in one season, with that season's pictures. */
interface Subject {
  map: TrailMap
  hill: SkiHill
  items: readonly SkiItem[]
}

/**
 * A decoded picture and what it is of, held until the next one has arrived: the lines never lie over another picture's
 * ground, and a change of season does not blank the page.
 */
function usePicture(picture: TrailPicture | null, style: PicturePainting, of: Subject | null) {
  const [shown, setShown] = useState<{
    picture: TrailPicture
    style: PicturePainting
    image: HTMLImageElement
    of: Subject
  } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const url = picture && trailPictureUrl(picture.images[style])
  useEffect(() => {
    if (!picture || !url || !of) return
    let gone = false
    const image = new Image()
    image.src = url
    image.decode().then(
      () => {
        if (gone) return
        setFailed(null)
        setShown({ picture, style, image, of })
      },
      () => {
        if (!gone) setFailed(url)
      },
    )
    return () => {
      gone = true
    }
  }, [picture, style, of, url, tries])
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

/** A hidden stretch's dots have no white edge as a run has, so on dark ground a black run's are drawn light. */
const hiddenColor = (dark: boolean) => [
  'match',
  ['get', 'rating'],
  ...(['easy', 'intermediate', 'advanced', 'expert'] as const).flatMap((id) => [
    id,
    dark && (id === 'advanced' || id === 'expert') ? '#e3e9f4' : ratingColor(id),
  ]),
  'lift',
  LIFT_COLOR,
  UNRATED_COLOR,
]
const HIDDEN_BY_DAY = hiddenColor(false)
const HIDDEN_AT_NIGHT = hiddenColor(true)

/** Start from each new picture's home view, keeping the map and image source in place. */
function PictureFraming(props: Pick<Parameters<typeof useTerrainFraming>[0], 'home' | 'subject' | 'margin'>) {
  useTerrainFraming({ ...props, flat: true, exaggeration: 1 })
  return null
}

/** One picture and everything on it. */
function Picture({
  picture,
  image,
  colors,
  night,
  movingLifts,
  places,
  floodlights,
  whole,
  over,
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
  /** Painted after dark. */
  night: boolean
  movingLifts: boolean
  /** The names of peaks and towns. */
  places: boolean
  floodlights: boolean
  /** The whole picture is what is being shown, as at a tour's start. */
  whole: boolean
  /** More to draw on the picture, given what puts a place on the ground onto it. */
  over: (place: ReturnType<typeof placesOnPicture>) => ReactNode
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
    if (whole) return { ...home, key: 'whole' }
    if (chosen) return { key: chosen.id, points: flat(chosen.points), ...view }
    const line = drawnRoute?.line ?? []
    return line.length > 1 && !selected ? { key: `route:${line[0]}:${line.length}`, points: flat(line), ...view } : null
  }, [chosen, selected, drawnRoute, whole, home])
  return (
    <>
      <PictureFraming
        key={`${hill.season ?? 'winter'}:${picture.id}:${picture.bearing}:${picture.w}`}
        home={home}
        subject={subject}
        margin={margin}
      />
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
        color={night ? HIDDEN_AT_NIGHT : HIDDEN_BY_DAY}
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
        <>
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
          {places && <SkiPlaces hill={onPicture} onPicture dark={night} />}
          {floodlights && <SkiFloodlights hill={onPicture} dark={night} />}
          {movingLifts && (
            <Suspense fallback={null}>
              <SkiMovingLifts hill={onPicture} onPicture />
            </Suspense>
          )}
        </>
      )}
      {over(place)}
    </>
  )
}

const PICTURE_NAMES: Record<TrailPicture['id'], string> = {
  hill: 'Whole hill',
  closer: 'Closer look',
  poster: 'Poster',
}
/** A poster is painted in the browser, so it has no files. */
const NO_IMAGES: TrailPicture['images'] = {
  painted: '',
  simple: '',
  'painted-sunset': '',
  'simple-sunset': '',
  'painted-night': '',
  'simple-night': '',
}
/** What the page goes on in round a poster. */
const POSTER_PAGE = { sky: '#2f78bd', foot: '#f3f6f9' }

const paintedLight = (style: PicturePainting): PictureLight =>
  style.endsWith('-night') ? 'night' : style.endsWith('-sunset') ? 'sunset' : 'day'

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
  light,
  snowfall,
  bare,
  barOpen,
  glyphs = GLYPHS,
  controls,
  overlays,
  options,
  legend,
  deferResize,
  isMobile,
  posterSource,
  posterLayout,
  canExport,
  onPoster,
  children,
  ...rest
}: Omit<ComponentProps<typeof Picture>, 'picture' | 'image' | 'colors' | 'night'> & {
  url: string
  style: PictureStyle
  /** The light the hill is painted in, as the look has it. The poster is a sheet to print, always by day. */
  light: PictureLight
  snowfall: boolean
  /** Only the picture: no buttons and no legend. */
  bare: boolean
  /** A tour or a replay has its bar along the foot. */
  barOpen: boolean
  posterSource: PosterSource
  /** The sheet requested in the address, if any. */
  posterLayout: PosterLayout | null
  canExport: boolean
  /** Left out in summer: a poster is painted with snow on the ground. */
  onPoster?: (layout: PosterLayout | null) => void
  /** The street map's font server, which the page has already read. */
  glyphs?: StyleSpecification['glyphs']
  /** The way back to the ground map. */
  controls: ReactNode
  /** The Layers panel's switches and choices. */
  overlays: ComponentProps<typeof MapLayersControl>['overlays']
  options: ReactNode
  /** Given the way the picture looks and what of the hill is on it. */
  legend: (facing: string, shown: SkiHill) => ReactNode
  deferResize: boolean
  children: ReactNode
}) {
  const { data, error, retry } = useFetchData<TrailMap>(url)
  const map = data?.version === TRAIL_MAP_VERSION ? data : null
  const posterOpen = posterLayout !== null
  const sheetName = posterLayout === 'sign' ? 'sign' : 'poster'
  const id = selected?.id ?? null
  // Which picture is open, and the choice it was opened for: a new choice opens the picture that shows it best.
  const [open, setOpen] = useState<{ id: TrailPicture['id']; item: string | null }>({ id: 'hill', item: null })
  const wanted = map && (open.item === id ? open.id : pictureFor(map, id, open.id))
  if (wanted && (open.item !== id || open.id !== wanted)) setOpen({ id: wanted, item: id })
  const picture = map?.pictures.find((each) => each.id === wanted) ?? null
  const of = useMemo(() => map && { map, hill, items }, [map, hill, items])
  const baked = usePicture(posterOpen ? null : picture, paintingFor(style, light), of)
  const { failed, retry: again } = baked
  const [way, setWay] = useState('best')
  const poster = usePoster(posterSource, posterLayout, way === 'best' ? null : Number(way), isMobile)
  const posterPicture = useMemo<TrailPicture | null>(
    () => poster.poster && { ...poster.poster.picture, id: 'poster', images: NO_IMAGES },
    [poster.poster],
  )
  // A direct link to a sheet has no decoded trail picture to return to yet. Keep the sheet in place until it arrives.
  const showingSheet = !!posterPicture && (posterOpen || (!baked.shown && !hill.season))
  const shown =
    showingSheet && poster.poster
      ? {
          picture: posterPicture,
          image: poster.poster.images,
          colors: POSTER_PAGE,
          light: 'day' as PictureLight,
          of: { hill, items },
        }
      : baked.shown && {
          ...baked.shown,
          colors: baked.shown.of.map.colors[baked.shown.style],
          light: paintedLight(baked.shown.style),
        }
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
  const lost =
    shown && (posterOpen ? poster.ready : !showingSheet) && selected && !pictureShows(shown.picture, selected)
  return (
    <div
      className="h-full"
      data-testid="ski-trail-map"
      data-picture={shown?.picture.id}
      data-layout={showingSheet ? poster.poster?.layout : undefined}
      data-light={shown?.light}
      data-season={shown?.of.hill.season ?? 'winter'}
    >
      <MapView
        className={bare ? BARE_MAP : undefined}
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
          bare ? null : (
            <MapControls position="top-right" showZoom={!isMobile}>
              {controls}
              {!posterOpen && (
                <MapLayersControl className={LAYERS_BESIDE_BUTTON} overlays={overlays}>
                  {options}
                </MapLayersControl>
              )}
            </MapControls>
          )
        }
      >
        {shown && (
          <Picture
            picture={shown.picture}
            image={shown.image}
            colors={shown.colors}
            night={shown.light === 'night'}
            hill={shown.of.hill}
            items={shown.of.items}
            selected={selected}
            isMobile={isMobile}
            {...rest}
          />
        )}
        {!bare && (onPoster || (map && map.pictures.length > 1)) && (
          <div className="absolute left-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_3.75rem)] z-10 max-w-[calc(100%-5rem)] space-y-1.5 md:left-auto md:right-14 md:top-2">
            <div className="w-80 max-w-full rounded-md bg-background shadow-sm">
              <SegmentedControl
                label="Picture"
                size={isMobile ? 'sm' : 'md'}
                options={[
                  ...(map?.pictures ?? []).map(({ id: each }) => ({ value: each, label: PICTURE_NAMES[each] })),
                  ...(onPoster
                    ? [
                        { value: 'poster' as const, label: PICTURE_NAMES.poster },
                        { value: 'sign' as const, label: 'Sign', title: 'Square trail sign · 3 × 3 ft' },
                      ]
                    : []),
                ]}
                value={posterLayout ?? wanted ?? 'hill'}
                onChange={(next) => {
                  if (next === 'poster' || next === 'sign') onPoster?.(next)
                  else {
                    onPoster?.(null)
                    setOpen({ id: next, item: id })
                  }
                }}
              />
            </div>
            {posterOpen && (
              <div className="flex w-80 max-w-full gap-1.5">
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
                {canExport && (
                  <PosterSave
                    poster={poster.ready ? poster.poster : null}
                    hillId={hill.id}
                    title={posterSource.name}
                    sign={posterLayout === 'sign' ? poster : undefined}
                  />
                )}
              </div>
            )}
          </div>
        )}
        {posterOpen && poster.ready && !!poster.poster?.unnamed.length && !selected && !bare && !barOpen && (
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
            <p className="font-medium">
              {poster.error ? `Could not paint the ${sheetName}` : `Painting the ${sheetName}`}
            </p>
            <p className="mt-1 text-muted-foreground">{poster.error ?? `${poster.stage}…`}</p>
            {poster.error && (
              <Button size="sm" variant="outline" className="mt-3" onClick={poster.retry}>
                Try again
              </Button>
            )}
            {poster.error && posterLayout === 'sign' && poster.edits && (
              <Button size="sm" variant="outline" className="ml-2 mt-3" onClick={() => poster.setEdits(null)}>
                Remove details
              </Button>
            )}
          </div>
        )}
        {lost && (
          <p
            role="status"
            className={cn(
              'absolute left-1/2 z-10 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-md border border-border bg-background px-3 py-1.5 text-sm shadow-sm',
              barOpen ? 'top-28 md:top-14' : 'bottom-10',
            )}
          >
            {selected.title} is out of sight in this picture
          </p>
        )}
        {snowfall && !posterOpen && !showingSheet && <SkiSnowfall />}
        {shown &&
          !posterOpen &&
          !showingSheet &&
          !bare &&
          legend(looking(shown.picture.bearing), legendHill(shown.of.hill, shown.picture))}
        {children}
      </MapView>
    </div>
  )
}
