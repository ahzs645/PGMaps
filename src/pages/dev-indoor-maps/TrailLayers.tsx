import { outdoorLevels, outdoorRuns, type outdoorRoute } from './outdoorVisibility'
import { AccessLayers } from './AccessLayers'
import { belowToolbar, cameraTop, mapOptions } from './mobileToolbar'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Map as MapGL } from 'maplibre-gl'
import { BusFront, DoorOpen, X } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { textColumn, numberColumn } from '@/components/map/tableColumns'
import { extent } from './alignment'
import { FitButton } from './FitButton'
import type { FittedTransformation } from '../dev-georeference/transforms'
import {
  buildingNames,
  labelSpot,
  labelSpots,
  nameSides,
  spreadNumbers,
  type LabelSpot,
  type NameSide,
} from './campusLabels'
import { OUTDOOR_ZOOM, type CampusMark } from './campusMarks'
import type { Walking, Decision, XY, Stop } from './walking'
import type { Entrance } from './entrances'
import type { Overview, OutdoorLine } from './campusJourney'
import type { Planner } from './TrailPlanner'
import { STEEPEST_WALKED, type NetworkSlopes } from './campusGround'
import { campusPalette, slopeColours } from './presentation'
import { deckWalk } from './deckWalk'
import { keepPathsOnDeck } from './floorLayer'
import type { CampusFlight } from './campusFlight'
import { useDark } from './useDark'

/** The campus map's colours (shared with the phone) and the casing that lifts a line off the basemap. */
function useLook() {
  const dark = useDark()
  return { palette: campusPalette(dark), casing: dark ? '#0b1f22' : '#ffffff' }
}

type Lines = GeoJSON.FeatureCollection<GeoJSON.LineString>
type Points = GeoJSON.FeatureCollection<GeoJSON.Point>
function line(id: string, coordinates: number[][], level?: number): GeoJSON.Feature<GeoJSON.LineString> {
  return { type: 'Feature', properties: { id, level }, geometry: { type: 'LineString', coordinates } }
}
const trailModes = [
  { label: 'Walk', value: 'walk' },
  { label: 'Original', value: 'original' },
  { label: 'Review', value: 'review' },
] as const
type TrailData = ReturnType<typeof createTrailData> & { filter?: readonly unknown[] }
const slopeColour = ['match', ['get', 'slope'], ...Object.entries(slopeColours).flat(), slopeColours.unmeasured]
/** The walking paths coloured by how steep the ground under them is. */
function SlopeLines({ slopes }: { slopes: NetworkSlopes }) {
  const { casing } = useLook()
  const style = { data: slopes.lines, sourceKey: 'unbc-slopes', sourceTolerance: 0, interactive: false } as const
  return (
    <>
      <MapLineLayer {...style} layerOrder={33} color={casing} width={6} opacity={0.9} />
      <MapLineLayer {...style} layerOrder={34} color={slopeColour} width={4} opacity={1} />
    </>
  )
}

/** Where the pointer is on a walk's profile. */
export function ProfileSpot({ at }: { at: XY }) {
  return (
    <MapMarker longitude={at[0]} latitude={at[1]}>
      <MarkerContent>
        <span
          className="block size-3.5 rounded-full border-2 border-white bg-slate-900 shadow-md"
          data-testid="profile-spot"
        />
      </MarkerContent>
    </MapMarker>
  )
}

export function groundTraces(
  network: Walking,
  levels: ReadonlyMap<string, number>,
  hidden?: ReadonlyMap<string, unknown>,
): Lines {
  return {
    type: 'FeatureCollection',
    features: outdoorRuns(network, levels, hidden).map((run) => line(run.id, run.coordinates, run.level)),
  }
}

export function createTrailData(network: Walking, steepest?: ReadonlyMap<string, number>, fit?: FittedTransformation) {
  const { walks, pathIds, point, onEdge, anchor, choices, originalChoices, source, pathLength, nameOf } = network
  const all = Object.values(walks.nodes).map((n) => n.coordinate)
  const originals: Lines = {
    type: 'FeatureCollection',
    features: pathIds.map((id) => line(id, walks.paths[id].coordinates)),
  }
  // The campus model draws the upper walk. Paths and slopes, trip overviews
  // and entrance review draw the network's own lines, which go round the same corners.
  const deck = fit && deckWalk(network, fit)
  const levels = outdoorLevels(network)
  const edges: Lines = {
    type: 'FeatureCollection',
    features: walks.edges.map((e) =>
      line(
        e.id,
        deck?.segments.get(e.id) ?? network.curves.get(e.id) ?? [point(e.from), point(e.to)],
        levels.get(e.id),
      ),
    ),
  }
  const working = groundTraces(network, levels, deck?.segments)
  const proposals: Points = {
    type: 'FeatureCollection',
    features: walks.review.map((d) => ({
      type: 'Feature',
      properties: { id: d.id },
      geometry: { type: 'Point', coordinates: d.coordinate },
    })),
  }
  const shelter = anchor('P01')
  const traces = [
    defineTableSource<string>({
      id: 'traces',
      label: 'Original paths and shelter',
      rows: originalChoices,
      getRowId: (id) => id,
      getRowCenter: (id) => source.nodes[source.anchors[id]].coordinate,
      columns: [
        textColumn('id', 'ID', (id) => id),
        textColumn('name', 'Name', (id) => nameOf(id)),
        numberColumn('length', 'Length (m)', (id) => (id === 'P01' ? null : pathLength(id))),
      ],
    }),
  ]
  const lengths = new Map<string, number>()
  for (const edge of walks.edges) {
    if (edge.sourceRoute) lengths.set(edge.sourceRoute, (lengths.get(edge.sourceRoute) ?? 0) + edge.lengthMetres)
  }
  const revised = [
    defineTableSource<string>({
      id: 'walk',
      label: 'Walking paths and shelter',
      rows: choices,
      getRowId: (id) => id,
      getRowCenter: (id) => anchor(id).coordinate,
      columns: [
        textColumn('id', 'ID', (id) => id),
        textColumn('name', 'Name', (id) => nameOf(id)),
        textColumn('source', 'Source', (id) =>
          id.startsWith('U') ? 'Added in the editor' : id.startsWith('W') ? 'Added approach' : 'Trail Map',
        ),
        numberColumn('length', 'Length (m)', (id) => lengths.get(id)),
        numberColumn('steepest', 'Steepest (%)', (id) => steepest?.get(id), {
          format: (value) => (value > STEEPEST_WALKED ? 'Over ' + STEEPEST_WALKED : value.toFixed(0)),
        }),
      ],
    }),
  ]
  const records = [
    defineTableSource<Decision>({
      id: 'review',
      label: 'Connection review',
      rows: walks.review,
      getRowId: (d) => d.id,
      getRowCenter: (d) => d.coordinate,
      columns: [
        textColumn('id', 'ID', (d) => d.id),
        textColumn('title', 'Location', (d) => d.title),
        numberColumn('gap', 'Gap (m)', (d) => d.gapMetres),
        textColumn('status', 'Network decision', (d) => d.outcome ?? d.status),
        textColumn('snow', 'Nearby bands', (d) => d.nearby?.map((i) => 'P' + i).join(', ') || 'None'),
        textColumn('reason', 'Reason', (d) => d.reason),
      ],
    }),
  ]

  return {
    network,
    all,
    working,
    levels,
    upperWalk: deck,
    originals,
    edges,
    proposals,
    shelter,
    traces,
    revised,
    records,
    onEdge: deck?.pick ?? onEdge,
    anchor,
  }
}
export function TraceLines({
  data,
  raw = false,
  dim = false,
  comparison = false,
  approaches = false,
  faint = false,
}: {
  data: TrailData
  raw?: boolean
  dim?: boolean
  comparison?: boolean
  /** Tell the approaches added to the trail map apart (the Trails view's own review). */
  approaches?: boolean
  /** Thin and see-through, for a background to the campus. */
  faint?: boolean
}) {
  const traces = raw ? data.originals : data.working
  const source = raw ? 'unbc-traces' : 'unbc-working'
  const { palette, casing } = useLook()
  return (
    <>
      <MapLineLayer
        sourceKey={source}
        data={traces}
        filter={raw ? undefined : data.filter}
        sourceTolerance={0}
        layerOrder={20}
        color={casing}
        width={comparison ? 2.5 : faint ? 3 : dim ? 4.5 : 5.5}
        opacity={faint ? 0.35 : dim ? 0.6 : 0.85}
        interactive={false}
      />
      <MapLineLayer
        sourceKey={source}
        data={traces}
        filter={raw ? undefined : data.filter}
        sourceTolerance={0}
        layerOrder={21}
        color={
          raw || !approaches
            ? palette.path
            : ['match', ['slice', ['get', 'id'], 0, 1], ['W', 'U'], '#8a86f0', palette.path]
        }
        width={comparison ? 1 : faint ? 1.5 : dim ? 2.5 : 3}
        opacity={faint ? 0.55 : dim ? 0.85 : 1}
        interactive={false}
      />
    </>
  )
}

export function PathPicker({
  data: { edges, onEdge, filter },
  pick,
  covered,
}: {
  data: TrailData
  pick: (stop: Stop) => void
  /** Whether something drawn over the path took the click. */
  covered?: (at: XY) => boolean
}) {
  return (
    <MapLineLayer
      data={edges}
      filter={filter}
      layerOrder={42}
      sourceTolerance={0}
      color="#000000"
      width={15}
      opacity={0}
      onFeatureClick={(id, e) => {
        if (e.lngLat && !covered?.(e.lngLat)) pick(onEdge(id, e.lngLat))
      }}
    />
  )
}
export function Pin({ coordinate, label }: { coordinate: XY; label: 'A' | 'B' }) {
  const { badge } = useLook().palette
  return (
    <MapMarker longitude={coordinate[0]} latitude={coordinate[1]}>
      <MarkerContent>
        <span
          aria-label={label === 'A' ? 'Start' : 'End'}
          className="grid size-7 place-items-center rounded-full border-2 border-white text-xs font-bold shadow-md"
          style={{ backgroundColor: label === 'A' ? badge.start : badge.end, color: badge.text }}
        >
          {label}
        </span>
      </MarkerContent>
    </MapMarker>
  )
}

const nothing: readonly XY[] = []
/** The bus shelter, whose label gives way to the building numbers (`avoid`) around it. */
export function Shelter({
  data: { shelter },
  pick,
  avoid = nothing,
}: {
  data: TrailData
  pick: () => void
  avoid?: readonly XY[]
}) {
  const { badge } = useLook().palette
  const { map, isLoaded } = useMap()
  const [spot, setSpot] = useState<LabelSpot | undefined>(labelSpots[0])
  useEffect(() => {
    if (!map || !isLoaded) return
    return onEveryMove(map, () =>
      setSpot((shown) =>
        labelSpot(
          map.project(shelter.coordinate),
          spreadNumbers(avoid.map((at) => map.project(at))).filter((n) => n !== undefined),
          shown,
        ),
      ),
    )
  }, [map, isLoaded, shelter, avoid])
  if (!spot) return null
  return (
    <MapMarker longitude={shelter.coordinate[0]} latitude={shelter.coordinate[1]}>
      <MarkerContent>
        <div className="relative size-0">
          <button
            type="button"
            aria-label="Bus shelter"
            className="absolute flex h-7 -translate-x-1/2 -translate-y-1/2 items-center rounded-md border border-white px-1.5 shadow-md"
            style={{ backgroundColor: badge.bus, color: badge.text, left: spot.x, top: spot.y }}
            onClick={(e) => {
              e.stopPropagation()
              pick()
            }}
          >
            <BusFront className="size-4" aria-hidden="true" />
          </button>
        </div>
      </MarkerContent>
    </MapMarker>
  )
}

/** Runs now, as the map moves, and when it settles onto ground whose heights have just come in. */
function onEveryMove(map: MapGL, place: () => void) {
  place()
  const events = ['move', 'resize', 'idle'] as const
  for (const event of events) map.on(event, place)
  return () => {
    for (const event of events) map.off(event, place)
  }
}

export interface BuildingNumber {
  id: string
  at: XY
  label: string
}
type Placed = { x: number; y: number; side?: NameSide } | null
const samePlace = (a: Placed | undefined, b: Placed | undefined) =>
  a?.x === b?.x && a?.y === b?.y && a?.side === b?.side && (a === null) === (b === null)
const noStops: readonly XY[] = []
const noLandmarks: readonly CampusMark[] = []
/**
 * The building numbers, which are also the way into each building. A name stands beside a number where
 * there is room, so more of them show as the map comes closer.
 */
export function BuildingNumbers({
  numbers,
  notes,
  stops = noStops,
  landmarks = noLandmarks,
  onEnter,
}: {
  numbers: readonly BuildingNumber[]
  /** What to say of some buildings, in place of every name. The other numbers step back. */
  notes?: ReadonlyMap<string, string>
  /** Other labels that names keep clear of. */
  stops?: readonly XY[]
  /** The marks outdoors with a name under them, which show from `OUTDOOR_ZOOM`. */
  landmarks?: readonly CampusMark[]
  onEnter: (id: string) => void
}) {
  const { building, text } = useLook().palette.badge
  const { map, isLoaded } = useMap()
  /** How far each stands from its building, in pixels, and where its name goes; null where it has no room. */
  const [places, setPlaces] = useState<readonly Placed[]>([])
  useEffect(() => {
    if (!map || !isLoaded) return
    return onEveryMove(map, () => {
      const homes = numbers.map((n) => map.project(n.at))
      const spots = spreadNumbers(homes)
      setPlaces((last) => {
        const sides = nameSides(
          numbers.map(({ id }, i) =>
            notes?.has(id)
              ? { at: spots[i] ?? homes[i], name: notes.get(id), always: true }
              : { at: spots[i], name: notes ? undefined : buildingNames[id] },
          ),
          {
            stops: [
              ...stops.map((at) => map.project(at)),
              ...(map.getZoom() < OUTDOOR_ZOOM ? noLandmarks : landmarks).map(({ at, name }) => {
                const { x, y } = map.project(at)
                return { x, y, under: name }
              }),
            ],
            // The map's buttons stand along its right edge.
            width: map.getContainer().clientWidth - 52,
            shown: last.map((p) => p?.side),
          },
        )
        const next = numbers.map(({ id }, i): Placed => {
          const spot = spots[i] ?? (notes?.has(id) ? homes[i] : undefined)
          return spot
            ? { x: Math.round(spot.x - homes[i].x), y: Math.round(spot.y - homes[i].y), side: sides[i] }
            : null
        })
        return last.length === next.length && next.every((p, i) => samePlace(p, last[i])) ? last : next
      })
    })
  }, [map, isLoaded, numbers, notes, stops, landmarks])
  return numbers.map(({ id, at, label }, i) => {
    const place = places[i]
    if (place === null) return null
    const note = notes?.get(id)
    const name = note ?? buildingNames[id]
    return (
      <MapMarker longitude={at[0]} latitude={at[1]} key={id}>
        <MarkerContent>
          <button
            type="button"
            aria-label={name ? label + ', ' + name : label}
            className={cn(
              'relative block rounded-md border border-white px-1.5 py-0.5 text-xs font-bold shadow transition-[filter,opacity] hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              notes && !note && 'opacity-60',
            )}
            style={{ backgroundColor: building, color: text, left: place?.x, top: place?.y }}
            onClick={() => onEnter(id)}
          >
            {id}
            {name && place?.side && (
              <span
                className={cn(
                  'absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border bg-background/90 px-1.5 py-0.5 font-semibold text-foreground shadow-sm',
                  place.side === 'right' ? 'left-full ml-0.5' : 'right-full mr-0.5',
                )}
              >
                {name}
              </span>
            )}
          </button>
        </MarkerContent>
      </MapMarker>
    )
  })
}

export function TrailLayers({ pitch, data, plan: p }: { pitch: number; data: TrailData; plan: Planner }) {
  const angle = useEffectEvent(() => pitch)
  const { all, originals, proposals, shelter, traces, revised, records, anchor } = data
  const { map, isLoaded } = useMap()
  const { review, mode, original, selected, from, to } = p
  const route = mode === 'walk' ? p.route : undefined
  // The slope and the snow clearing colour the same lines.
  const slopes = mode === 'walk' && p.access.slope && p.access.priority === 'off' ? p.slopes : undefined
  const visible = useMemo(
    () =>
      review
        ? [review.coordinate, review.targetCoordinate ?? review.coordinate]
        : (original?.coordinates ?? route?.drawn ?? all),
    [review, original, route, all],
  )
  // Keep manual panning while selecting a second endpoint. A new route or reviewed
  // feature changes the extent, switching basemaps keeps the same geographic data.
  const [overviewFor, showAll] = useState<typeof visible | null>(null)
  const showingAll = overviewFor === visible
  const fit = showingAll ? all : visible
  const [refit, setRefit] = useState(0)
  useEffect(() => {
    if (!map || !isLoaded) return
    const h = map.getContainer().clientHeight
    map.fitBounds(extent(fit), {
      duration: 0,
      pitch: angle(),
      bearing: 0,
      maxZoom: fit === all ? 17 : 19.5,
      padding: { top: cameraTop(map.getContainer(), 130, 0.25), bottom: Math.min(176, h * 0.26), left: 48, right: 55 },
    })
  }, [map, isLoaded, fit, refit, all])
  const highlight = useMemo<Lines>(
    () => ({
      type: 'FeatureCollection',
      features: visible !== all && visible.length > 1 ? [line('selection', visible)] : [],
    }),
    [visible, all],
  )
  const table = useMapTable({
    sources: mode === 'review' ? records : mode === 'walk' ? revised : traces,
    url: false,
    inlineButton: true,
    buttonLabel: 'Open trail table',
    selectedRowId: selected,
    flyOnSelect: false,
    onSelectRow: (row, source) => {
      if (source.id === 'review') p.select((row as Decision).id)
      else if (mode === 'walk') p.pick(anchor(row as string))
      else p.select(row as string)
    },
  })
  return (
    <>
      <AccessLayers access={p.access} walk={mode === 'walk'} network={data.network} edges={data.edges} />
      <TraceLines
        data={data}
        raw={mode !== 'walk'}
        dim={!!route || !!original}
        comparison={p.access.priority !== 'off'}
        approaches
      />
      {mode === 'walk' && <PathPicker data={data} pick={p.pick} />}
      {mode === 'original' && (
        <MapLineLayer
          data={originals}
          layerOrder={42}
          sourceTolerance={0}
          color="#000000"
          width={15}
          opacity={0}
          onFeatureClick={(id) => p.select(id)}
        />
      )}
      {mode === 'review' && (
        <MapCircleLayer
          data={proposals}
          layerOrder={45}
          color="#ffbd38"
          radius={6}
          strokeColor="#41250d"
          strokeWidth={2}
          selectedId={selected}
          onFeatureClick={(id) => p.select(id)}
        />
      )}
      {highlight.features.length > 0 && (
        <>
          <MapLineLayer
            data={highlight}
            layerOrder={30}
            sourceTolerance={0}
            color="#ffffff"
            width={slopes ? 14 : 9}
            opacity={1}
            interactive={false}
          />
          <MapLineLayer
            data={highlight}
            layerOrder={31}
            sourceTolerance={0}
            color="#1457ee"
            width={slopes ? 10 : 5}
            opacity={1}
            interactive={false}
          />
        </>
      )}
      {slopes && <SlopeLines slopes={slopes} />}
      {mode === 'walk' && (
        <>
          {from && <Pin label="A" coordinate={from.marker ?? from.coordinate} />}
          {to && <Pin label="B" coordinate={to.marker ?? to.coordinate} />}
          {route && p.spot && <ProfileSpot at={p.spot} />}
        </>
      )}
      {mode !== 'review' && !(mode === 'walk' && (from?.id === 'P01' || to?.id === 'P01')) && (
        <Shelter data={data} pick={() => (mode === 'walk' ? p.pick(shelter) : p.select('P01'))} />
      )}
      <MapTableBridge table={table} />
      <div style={belowToolbar} className="absolute right-3 top-3" data-map-chrome>
        {table.button}
      </div>
      <div style={belowToolbar} className="absolute left-3 top-16 flex items-center gap-1.5" data-map-chrome>
        <SegmentedControl
          label="Trail view"
          value={mode}
          options={trailModes}
          fullWidth={false}
          variant="solid"
          className={mapOptions}
          onChange={p.change}
        />
        {(selected || (mode === 'walk' && (from || to))) && (
          <Button
            variant="outline"
            size="icon"
            className="size-auto min-h-9 min-w-9 self-stretch rounded-lg border-input shadow-md"
            aria-label="Clear trail selection"
            title="Clear selection"
            onClick={p.clear}
          >
            <X />
          </Button>
        )}
      </div>
      <FitButton
        label={showingAll && visible !== all ? 'Fit selection' : 'Fit all trails'}
        onClick={() => {
          showAll(showingAll ? null : visible)
          setRefit((i) => i + 1)
        }}
      />
      {table.layout.bottomPane && (
        <div className="absolute inset-x-0 bottom-0 z-30 h-64 border-t bg-background">{table.layout.bottomPane}</div>
      )}
    </>
  )
}

function collection(lines: XY[][]): Lines {
  return {
    type: 'FeatureCollection',
    features: lines.filter((l) => l.length > 1).map((l, i) => line(String(i), l)),
  }
}

const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1]
const tips = ({ points }: OutdoorLine) => [points[0], points.at(-1)!]

export function JourneyLayers({
  pitch,
  trails,
  overview: o,
  outside,
  activeStep,
  ends,
  inside,
  spot,
  flight,
  onStep,
}: {
  pitch: number
  flight: CampusFlight
  trails: TrailData
  overview: Overview
  outside: ReturnType<typeof outdoorRoute>
  activeStep?: number
  /** The ends drawn on the floors themselves. */
  ends: { start: boolean; end: boolean }
  /** Whether the floors, which draw the route's indoor part, are showing. */
  inside: boolean
  spot?: XY
  onStep: (i?: number) => void
}) {
  const { map, isLoaded } = useMap()
  const { palette, casing } = useLook()
  const angle = useEffectEvent(() => pitch)
  const [focus, setFocus] = useState(0)
  const { paths, groundSection: section, doors } = outside
  const following = activeStep !== undefined
  const followed = useRef(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    const back = followed.current
    followed.current = following
    // `FollowCamera` has the map while a step is followed.
    if (following) return
    const fit = () => {
      const container = map.getContainer()
      const bottom = Math.min(182, container.clientHeight * 0.28)
      const camera = map.cameraForBounds(extent(o.extent), {
        bearing: 0,
        maxZoom: 18.8,
        padding: { top: cameraTop(container, 150, 0.28), left: 55, right: 62, bottom },
      })
      return camera && { ...camera, bearing: 0, pitch: angle() }
    }
    flight.start(map, fit, !angle(), back ? 600 : 0)
  }, [map, isLoaded, o, following, focus, flight])
  const active = useMemo(() => collection(section ? [section] : []), [section])
  const data = useMemo(() => {
    return {
      all: collection([...(inside ? [] : o.indoor), ...paths]),
      rooms: collection(inside ? [] : o.indoor),
      paths: collection(paths),
    }
  }, [o, inside, paths])
  useEffect(() => (map && isLoaded ? keepPathsOnDeck(map) : undefined), [map, isLoaded])
  const style = { interactive: false, sourceTolerance: 0, opacity: 1 }
  return (
    <>
      <TraceLines data={trails} dim />
      <MapLineLayer {...style} data={data.all} layerOrder={31} color={casing} width={10} />
      <MapLineLayer {...style} data={data.rooms} layerOrder={32} color={palette.route.indoors} width={6} />
      <MapLineLayer {...style} data={data.paths} layerOrder={33} color={palette.route.outdoors} width={6} />
      {section && section.length > 1 && (
        <>
          <MapLineLayer {...style} data={active} layerOrder={36} color={casing} width={11} />
          <MapLineLayer {...style} data={active} layerOrder={37} color={palette.route.current} width={7} />
        </>
      )}
      {doors.map((door, i) => {
        // At short outdoor transfers a room pin can cover the adjacent button.
        // Keep paired entrances on opposite sides, clear of the endpoint pins.
        const partner = doors[i ^ 1]
        // On an open floor the button to the next floor is by the lift, just inside. Name a single door on
        // its outer side, unless the trip's own pin is there.
        const path = inside && !partner ? o.approaches.find((a) => tips(a).includes(door.coordinate)) : undefined
        const outer = path && tips(path).find((at) => at !== door.coordinate)
        const outward = outer && ![o.extent[0], o.extent.at(-1)!].some((at) => same(at, outer)) ? outer : undefined
        const above = outward
          ? outward[1] > door.coordinate[1]
          : partner
            ? door.coordinate[1] > partner.coordinate[1] ||
              (door.coordinate[1] === partner.coordinate[1] && i % 2 === 0)
            : door.coordinate[1] >= (o.extent[0][1] + o.extent.at(-1)![1]) / 2
        return (
          <MapMarker
            key={door.name + above}
            anchor={above ? 'bottom' : 'top'}
            offset={[0, above ? -18 : 18]}
            longitude={door.coordinate[0]}
            latitude={door.coordinate[1]}
          >
            <MarkerContent>
              <button
                type="button"
                className="rounded-md border-2 border-primary bg-background px-1.5 py-1 text-xs font-semibold text-foreground shadow"
                aria-label={'View indoor approach at ' + door.name}
                onClick={() => onStep(door.index)}
              >
                <DoorOpen className="mr-1 inline size-3.5" aria-hidden="true" />
                {door.name}
              </button>
            </MarkerContent>
          </MapMarker>
        )
      })}
      {outside.start && !(inside && ends.start) && <Pin label="A" coordinate={o.extent[0]} />}
      {outside.profile && spot && <ProfileSpot at={spot} />}
      {outside.end && !(inside && ends.end) && <Pin label="B" coordinate={o.extent.at(-1)!} />}
      {activeStep === undefined && <FitButton label="Fit entire route" onClick={() => setFocus((n) => n + 1)} />}
    </>
  )
}

export function EntranceLayers({
  pitch,
  trails,
  entrance: e,
  open,
}: {
  pitch: number
  trails: TrailData
  entrance: Entrance
  open: () => void
}) {
  const angle = useEffectEvent(() => pitch)
  const { map, isLoaded } = useMap()
  const data = useMemo<Lines>(() => ({ type: 'FeatureCollection', features: [line(e.room, e.approach)] }), [e])
  useEffect(() => {
    if (!map || !isLoaded) return
    function fitGap() {
      if (!map) return
      const h = map.getContainer().clientHeight
      map.fitBounds(extent(e.approach), {
        maxZoom: 20,
        duration: 0,
        pitch: angle(),
        bearing: 0,
        padding: {
          top: cameraTop(map.getContainer(), 104, 0.33),
          bottom: Math.min(124, h * 0.38),
          left: 74,
          right: 74,
        },
      })
    }
    fitGap()
    map.on('resize', fitGap)
    return () => {
      map.off('resize', fitGap)
    }
  }, [map, isLoaded, e])
  const north = e.tip[1] >= e.stop.coordinate[1]
  const { palette, casing } = useLook()
  return (
    <>
      <TraceLines data={trails} dim />
      <MapLineLayer interactive={false} data={data} layerOrder={31} width={8} color={casing} />
      <MapLineLayer interactive={false} data={data} layerOrder={32} width={4} color={palette.route.outdoors} />
      <MapMarker longitude={e.tip[0]} latitude={e.tip[1]} anchor={north ? 'bottom' : 'top'}>
        <MarkerContent>
          <Button variant="outline" size="xs" onClick={open}>
            <DoorOpen /> {e.room} · Floor {e.floor}
          </Button>
        </MarkerContent>
      </MapMarker>
      <MapMarker longitude={e.stop.coordinate[0]} latitude={e.stop.coordinate[1]} anchor={north ? 'top' : 'bottom'}>
        <MarkerContent>
          <span className="block rounded-md border bg-background px-2 py-1 text-center text-xs font-semibold shadow">
            <span>Trail {e.trail}</span>
            <span className="block font-normal">Entrance gap · {e.gap.toFixed(1)} m</span>
          </span>
        </MarkerContent>
      </MapMarker>
    </>
  )
}
