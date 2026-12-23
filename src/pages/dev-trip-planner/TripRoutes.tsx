import { useEffect, useMemo, useRef } from 'react'
import type { LngLatBoundsLike } from 'maplibre-gl'
import { MapNetworkWave } from '@pgmaps/geo-toolkit/map'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { cn } from '@/lib/utils'
import { RATING_LABELS, RATINGS, type PlannedRoute, type Rating } from '@/lib/tripPlanner/roads'
import { formatKm, type Trip } from '@/lib/tripPlanner/trip'
import { ORDER } from './TripMapLayers'
import { SEARCH_MS, type PlannedLeg, type SolvedLeg, type LegPhase } from './useTripPlan'

/** How hard a road is, in one set of colours for the line, the badge and the key. */
export const RATING_COLOURS: Readonly<Record<Rating, string>> = {
  easy: '#16a34a',
  care: '#f59e0b',
  hard: '#ea580c',
  severe: '#dc2626',
}

const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const line = (route: PlannedRoute, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: route.coordinates },
  properties,
})

export interface TripRoutesProps {
  legs: readonly PlannedLeg[]
  active: { solved: SolvedLeg; phase: LegPhase; progress: number } | null
  /** The leg opened in the list: its other routes show, and the rest of the trip stands back. */
  focused: string | null
  onLeg: (key: string) => void
  onRoute: (key: string, index: number) => void
  dark: boolean
  /** A data layer is on: the trip becomes a plain dashed line that no layer's colours are mistaken for. */
  plain: boolean
}

const WIDTH = ['interpolate', ['linear'], ['zoom'], 4, 2.2, 8, 4, 12, 7] as never
const CASING = ['interpolate', ['linear'], ['zoom'], 4, 4.2, 8, 7, 12, 11] as never

export function TripRoutes({ legs, active, focused, onLeg, onRoute, dark, plain }: TripRoutesProps) {
  const searching = active !== null
  // Between two searches the finished trip shows; while one spreads it steps aside.
  const rated = useMemo(
    () =>
      collection(
        legs.flatMap((leg) =>
          leg.phase === 'done' && leg.route
            ? leg.route.stretches.map(
                (stretch, i): GeoJSON.Feature => ({
                  type: 'Feature',
                  geometry: { type: 'LineString', coordinates: stretch.coordinates },
                  properties: {
                    id: leg.key,
                    part: i,
                    rating: stretch.rating,
                    km: formatKm(stretch.metres),
                    grade: Math.round(stretch.grade * 1000) / 10,
                  },
                }),
              )
            : [],
        ),
      ),
    [legs],
  )
  const whole = useMemo(
    () =>
      collection(legs.flatMap((leg) => (leg.phase === 'done' && leg.route ? [line(leg.route, { id: leg.key })] : []))),
    [legs],
  )
  const candidates = useMemo(() => {
    if (active && active.phase !== 'searching')
      return collection(
        active.solved.routes.map((route, i) => line(route, { id: `${active.solved.key}#${i}`, best: i === 0 })),
      )
    const leg = active ? undefined : legs.find(({ key }) => key === focused)
    return collection(
      (leg?.solved?.routes ?? []).flatMap((route, i) =>
        i === leg?.chosen ? [] : [line(route, { id: `${leg!.key}#${i}`, best: false })],
      ),
    )
  }, [active, legs, focused])

  const ink = dark ? '#ffffff' : '#18181b'
  const paper = dark ? '#0b0e12' : '#ffffff'
  const standing = searching ? 0 : focused ? (['case', ['==', ['get', 'id'], focused], 1, 0.28] as never) : 1
  return (
    <>
      <MapNetworkWave
        wave={active && active.phase !== 'waiting' ? active.solved.wave : null}
        durationMs={SEARCH_MS}
        leaving={active?.phase === 'found' || active?.phase === 'checking'}
        color={dark ? '#dbe2ea' : '#64748b'}
        headColor={dark ? '#ffffff' : '#1e293b'}
        trailOpacity={0.55}
        width={2.2}
        layerOrder={ORDER.wave}
      />
      <MapLineLayer
        data={candidates}
        color={paper}
        width={CASING}
        opacity={0.7}
        interactive={false}
        layerOrder={ORDER.route}
      />
      <MapLineLayer
        data={candidates}
        color={['case', ['get', 'best'], ink, dark ? '#c3c9d0' : '#71717a'] as never}
        width={['case', ['get', 'best'], 4, 2.6] as never}
        opacity={0.95}
        onFeatureClick={(id) => {
          const [key, index] = id.split('#')
          onRoute(key, Number(index))
        }}
        layerOrder={ORDER.route + 1}
      />
      <MapLineLayer
        data={whole}
        color={plain ? ink : '#111418'}
        width={CASING}
        opacity={standing}
        onFeatureClick={(id) => onLeg(id)}
        layerOrder={ORDER.route + 2}
      />
      <MapLineLayer
        key={plain ? 'plain' : 'rated'}
        data={plain ? whole : rated}
        color={
          plain
            ? paper
            : ([
                'match',
                ['get', 'rating'],
                ...RATINGS.flatMap((r) => [r, RATING_COLOURS[r]]),
                RATING_COLOURS.easy,
              ] as never)
        }
        width={plain ? 2.4 : WIDTH}
        dashArray={plain ? [1.6, 1.4] : undefined}
        lineCap={plain ? 'butt' : 'round'}
        opacity={standing}
        interactive={!plain}
        hoverHtml={(p) =>
          searching
            ? null
            : mapTooltipHtml({
                title: RATING_LABELS[p.rating as Rating],
                rows: [
                  ['Length', String(p.km)],
                  ['Average grade', `${Math.abs(Number(p.grade)).toFixed(1)}% ${Number(p.grade) < 0 ? 'down' : 'up'}`],
                ],
              })
        }
        onFeatureClick={(id) => onLeg(id)}
        layerOrder={ORDER.route + 3}
      />
    </>
  )
}

/** A numbered pin for each stop, standing on its place. The start and end of a loop share one. */
export function TripPins({
  trip,
  current,
  onStop,
}: {
  trip: Trip
  current: readonly string[]
  onStop: (id: string) => void
}) {
  const pins = trip.stops.filter(
    (stop, i) =>
      !trip.stops.slice(0, i).some((other) => other.longitude === stop.longitude && other.latitude === stop.latitude),
  )
  return pins.map((stop) => {
    const number = trip.stops.indexOf(stop) + 1
    const lit = current.includes(stop.id)
    return (
      <MapMarker key={stop.id} longitude={stop.longitude} latitude={stop.latitude} anchor="bottom">
        <MarkerContent>
          <button
            type="button"
            aria-label={`Stop ${number}, ${stop.name}`}
            title={stop.name}
            onClick={(event) => {
              event.stopPropagation()
              onStop(stop.id)
            }}
            className="group flex flex-col items-center focus-visible:outline-none"
          >
            <span
              className={cn(
                'flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-1 text-xs font-semibold tabular-nums text-zinc-900 shadow-md ring-1 ring-black/40 transition-transform group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-sky-500',
                lit && 'scale-125 group-hover:scale-125',
              )}
            >
              {number}
            </span>
            <span className="h-1.5 w-0.5 bg-white" aria-hidden="true" />
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-900 ring-1 ring-white" aria-hidden="true" />
          </button>
        </MarkerContent>
      </MapMarker>
    )
  })
}

export interface CameraInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * Follows the search from leg to leg and comes back out to the whole trip at the end. A person who
 * moves the map has it to themselves until they ask to follow again (`target` changes).
 */
export function TripCamera({
  target,
  insets,
  calm,
  following,
  onTaken,
}: {
  target: { key: string; bounds: [number, number, number, number] } | null
  insets: CameraInsets
  calm: boolean
  following: boolean
  onTaken: () => void
}) {
  const { map, isLoaded } = useMap()
  const latest = useRef({ target, insets, onTaken })
  useEffect(() => {
    latest.current = { target, insets, onTaken }
  })
  const key = target?.key ?? null
  useEffect(() => {
    if (!map || !isLoaded || !key || !following) return
    const { target: to, insets: padding } = latest.current
    if (!to) return
    const { clientWidth, clientHeight } = map.getContainer()
    // Padding wider than the map would leave nowhere to fit anything.
    const room = clientWidth - padding.left - padding.right > 80 && clientHeight - padding.top - padding.bottom > 80
    const [west, south, east, north] = to.bounds
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ] as LngLatBoundsLike,
      { padding: room ? padding : 24, maxZoom: 10, duration: calm ? 0 : 1500, essential: false },
    )
  }, [map, isLoaded, key, following, calm])
  useEffect(() => {
    if (!map) return
    const taken = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) latest.current.onTaken()
    }
    map.on('dragstart', taken)
    map.on('zoomstart', taken)
    return () => {
      map.off('dragstart', taken)
      map.off('zoomstart', taken)
    }
  }, [map])
  return null
}
