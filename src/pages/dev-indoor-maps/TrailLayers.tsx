import { AccessLayers } from './AccessLayers'
import { belowToolbar, cameraTop } from './mobileToolbar'
import { useEffect, useMemo, useState } from 'react'
import { BusFront, DoorOpen, Focus, X } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { textColumn, numberColumn } from '@/components/map/tableColumns'
import { extent } from './alignment'
import type { Walking, Decision, XY, Stop } from './walking'
import type { Entrance } from './entrances'
import type { Overview } from './campusJourney'
import type { Planner } from './TrailPlanner'

type Lines = GeoJSON.FeatureCollection<GeoJSON.LineString>
type Points = GeoJSON.FeatureCollection<GeoJSON.Point>
function line(id: string, coordinates: number[][]): GeoJSON.Feature<GeoJSON.LineString> {
  return { type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates } }
}
const trailModes = [
  { label: 'Walk', value: 'walk' },
  { label: 'Original', value: 'original' },
  { label: 'Review', value: 'review' },
] as const
type TrailData = ReturnType<typeof createTrailData>
export function createTrailData({
  walks,
  pathIds,
  point,
  onEdge,
  anchor,
  choices,
  originalChoices,
  source,
  pathLength,
  nameOf,
}: Walking) {
  const all = Object.values(walks.nodes).map((n) => n.coordinate)
  const originals: Lines = {
    type: 'FeatureCollection',
    features: pathIds.map((id) => line(id, walks.paths[id].coordinates)),
  }
  const edges: Lines = {
    type: 'FeatureCollection',
    features: walks.edges.map((e) => line(e.id, [point(e.from), point(e.to)])),
  }
  const working: Lines = {
    type: 'FeatureCollection',
    features: walks.edges.flatMap((e) => (e.sourceRoute ? [line(e.sourceRoute, [point(e.from), point(e.to)])] : [])),
  }
  const links: Lines = {
    type: 'FeatureCollection',
    features: walks.edges.flatMap((e) => (e.assumptionId ? [line(e.assumptionId, [point(e.from), point(e.to)])] : [])),
  }
  const proposals: Points = {
    type: 'FeatureCollection',
    features: walks.review.map((d) => ({
      type: 'Feature',
      properties: { id: d.id },
      geometry: { type: 'Point', coordinates: d.coordinate },
    })),
  }
  const crossings: Points = {
    type: 'FeatureCollection',
    features: Object.values(walks.nodes).flatMap((n) =>
      (n.assumptionIds ?? []).map((id) => ({
        type: 'Feature' as const,
        properties: { id },
        geometry: { type: 'Point' as const, coordinates: n.coordinate },
      })),
    ),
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
        textColumn('source', 'Source', (id) => (id.startsWith('W') ? 'Added approach' : 'Trail Map')),
        numberColumn('length', 'Length (m)', (id) => lengths.get(id)),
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
    all,
    working,
    originals,
    edges,
    links,
    proposals,
    crossings,
    shelter,
    traces,
    revised,
    records,
    onEdge,
    anchor,
  }
}
export function TraceLines({
  data,
  raw = false,
  dim = false,
  comparison = false,
}: {
  data: TrailData
  raw?: boolean
  dim?: boolean
  comparison?: boolean
}) {
  const traces = raw ? data.originals : data.working
  const source = raw ? 'unbc-traces' : 'unbc-working'

  return (
    <>
      <MapLineLayer
        sourceKey={source}
        data={traces}
        sourceTolerance={0}
        layerOrder={20}
        color="#073a40"
        width={comparison ? 2 : dim ? 4 : 5}
        opacity={dim ? 0.64 : 0.9}
        interactive={false}
      />
      <MapLineLayer
        sourceKey={source}
        data={traces}
        sourceTolerance={0}
        layerOrder={21}
        color={raw ? '#60f1da' : ['case', ['==', ['slice', ['get', 'id'], 0, 1], 'W'], '#a6a3ff', '#60f1da']}
        width={comparison ? 1 : dim ? 2 : 3}
        opacity={dim ? 0.8 : 1}
        interactive={false}
      />
    </>
  )
}

export function PathPicker({ data: { edges, onEdge }, pick }: { data: TrailData; pick: (stop: Stop) => void }) {
  return (
    <MapLineLayer
      data={edges}
      layerOrder={42}
      sourceTolerance={0}
      color="#000000"
      width={15}
      opacity={0}
      onFeatureClick={(id, e) => {
        if (e.lngLat) pick(onEdge(id, e.lngLat))
      }}
    />
  )
}
export function Pin({ coordinate, label }: { coordinate: XY; label: string }) {
  return (
    <MapMarker longitude={coordinate[0]} latitude={coordinate[1]}>
      <MarkerContent>
        <span
          className={
            'fixed-palette grid size-7 place-items-center rounded-full border-2 border-white text-xs font-bold text-white shadow-md ' +
            (label === 'A' ? 'bg-emerald-800' : 'bg-rose-800')
          }
        >
          {label}
        </span>
      </MarkerContent>
    </MapMarker>
  )
}

export function Shelter({ data: { shelter }, pick }: { data: TrailData; pick: () => void }) {
  return (
    <MapMarker longitude={shelter.coordinate[0]} latitude={shelter.coordinate[1]} anchor="bottom">
      <MarkerContent>
        <button
          type="button"
          className="flex items-center gap-1 rounded-md border bg-background px-2 py-1.5 text-xs font-medium text-foreground shadow-md"
          onClick={(e) => {
            e.stopPropagation()
            pick()
          }}
        >
          <BusFront className="size-4" />
          Bus shelter
        </button>
      </MarkerContent>
    </MapMarker>
  )
}

export function TrailLayers({ data, plan: p }: { data: TrailData; plan: Planner }) {
  const { all, originals, links, proposals, crossings, shelter, traces, revised, records, anchor } = data
  const { map, isLoaded } = useMap()
  const { review, mode, original, selected, from, to } = p
  const route = mode === 'walk' ? p.route : undefined
  const visible = useMemo(
    () =>
      review
        ? [review.coordinate, review.targetCoordinate ?? review.coordinate]
        : (original?.coordinates ?? route?.coordinates ?? all),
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
      pitch: 0,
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
      <AccessLayers access={p.access} walk={mode === 'walk'} />
      <TraceLines
        data={data}
        raw={mode !== 'walk'}
        dim={!!route || !!original}
        comparison={p.access.priority !== 'off'}
      />
      {mode === 'walk' && (
        <>
          <MapCircleLayer
            data={crossings}
            layerOrder={26}
            color="#ffb12d"
            radius={4}
            strokeColor="#573714"
            strokeWidth={1.5}
          />
          <PathPicker data={data} pick={p.pick} />
        </>
      )}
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
            width={9}
            opacity={1}
            interactive={false}
          />
          <MapLineLayer
            data={highlight}
            layerOrder={31}
            sourceTolerance={0}
            color="#1457ee"
            width={5}
            opacity={1}
            interactive={false}
          />
        </>
      )}
      {mode === 'walk' && (
        <>
          <MapLineLayer
            data={links}
            layerOrder={36}
            sourceTolerance={0}
            color="#fff7df"
            width={7}
            opacity={1}
            interactive={false}
          />
          <MapLineLayer
            data={links}
            layerOrder={37}
            sourceTolerance={0}
            color="#ed8306"
            width={4}
            opacity={1}
            interactive={false}
          />
          {from && <Pin label="A" coordinate={from.coordinate} />}
          {to && <Pin label="B" coordinate={to.coordinate} />}
        </>
      )}
      {mode !== 'review' && !(mode === 'walk' && (from?.id === 'P01' || to?.id === 'P01')) && (
        <Shelter data={data} pick={() => (mode === 'walk' ? p.pick(shelter) : p.select('P01'))} />
      )}
      <MapTableBridge table={table} />
      <div style={belowToolbar} className="absolute right-3 top-3">
        {table.button}
      </div>
      <div style={belowToolbar} className="absolute left-3 top-16 flex items-center gap-1.5">
        <SegmentedControl
          label="Trail view"
          value={mode}
          options={trailModes}
          fullWidth={false}
          variant="solid"
          className="bg-background shadow"
          onChange={p.change}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={showingAll && visible !== all ? 'Fit selection' : 'Fit all trails'}
          onClick={() => {
            showAll(showingAll ? null : visible)
            setRefit((i) => i + 1)
          }}
        >
          <Focus />
        </Button>
        {(selected || (mode === 'walk' && (from || to))) && (
          <Button variant="outline" size="icon" aria-label="Clear trail selection" onClick={p.clear}>
            <X />
          </Button>
        )}
      </div>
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

export function JourneyLayers({
  trails,
  overview: o,
  activeStep,
  onStep,
}: {
  trails: TrailData
  overview: Overview
  activeStep?: number
  onStep: (i?: number) => void
}) {
  const { map, isLoaded } = useMap()
  const [focus, setFocus] = useState(0)
  const section = activeStep === undefined ? undefined : o.sections[activeStep]
  useEffect(() => {
    if (!map || !isLoaded) return
    const h = map.getContainer().clientHeight
    map.fitBounds(extent(section ?? o.extent), {
      duration: 0,
      pitch: 0,
      bearing: 0,
      maxZoom: section ? 20 : 18.8,
      padding: { top: cameraTop(map.getContainer(), 150, 0.28), left: 55, right: 62, bottom: Math.min(182, h * 0.28) },
    })
  }, [map, isLoaded, o, section, focus])
  const estimated = !!section && o.links.includes(section)
  const active = useMemo(() => collection(section ? [section] : []), [section])
  const data = useMemo(() => {
    return {
      all: collection([...o.indoor, ...o.walks, ...o.links]),
      rooms: collection(o.indoor),
      paths: collection(o.walks),
      links: collection(o.links),
    }
  }, [o])
  const style = { interactive: false, sourceTolerance: 0, opacity: 1 }
  return (
    <>
      <TraceLines data={trails} dim />
      <MapLineLayer {...style} data={data.all} layerOrder={31} color="#ffffff" width={10} />
      <MapLineLayer {...style} data={data.rooms} layerOrder={32} color="#7021c9" width={6} />
      <MapLineLayer {...style} data={data.paths} layerOrder={33} color="#1457ee" width={6} />
      <MapLineLayer {...style} data={data.links} layerOrder={34} color="#ffffff" width={7} />
      <MapLineLayer {...style} data={data.links} layerOrder={35} color="#d45505" width={4} dashArray={[1.5, 1.8]} />
      {section && section.length > 1 && (
        <>
          <MapLineLayer {...style} data={active} layerOrder={36} color="#ffffff" width={11} />
          {/* MapLineLayer reads its dash pattern when mounting the paint layer. */}
          <MapLineLayer
            key={estimated ? 'estimated' : 'trail'}
            {...style}
            data={active}
            layerOrder={37}
            color={estimated ? '#bf4600' : '#092e96'}
            width={7}
            dashArray={estimated ? [1.2, 1.2] : undefined}
          />
        </>
      )}
      {o.doors.map((door) => (
        <MapMarker
          key={door.name}
          anchor={door.name === '06-201' ? 'right' : 'bottom'}
          longitude={door.coordinate[0]}
          latitude={door.coordinate[1]}
        >
          <MarkerContent>
            <button
              type="button"
              className="mb-3 mr-3 rounded-md border-2 border-orange-500 bg-background px-1.5 py-1 text-xs font-semibold text-foreground shadow"
              aria-label={'View indoor approach at ' + door.name}
              onClick={() => onStep(door.index)}
            >
              <DoorOpen className="mr-1 inline size-3.5" aria-hidden="true" />
              {door.name}
            </button>
          </MarkerContent>
        </MapMarker>
      ))}
      <Pin label="A" coordinate={o.extent[0]} />
      <Pin label="B" coordinate={o.extent.at(-1)!} />
      {!section && (
        <div style={belowToolbar} className="absolute left-3 top-16 flex items-center gap-1.5">
          <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs font-medium shadow">
            {o.indoor.length > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-4 border-t-4 border-[#7021c9]" />
                Indoors
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="w-4 border-t-4 border-[#1457ee]" />
              Trail
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 border-t-4 border-dashed border-[#d45505]" />
              Assumed
            </span>
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Fit entire route"
            onClick={() => {
              setFocus((n) => n + 1)
            }}
          >
            <Focus />
          </Button>
        </div>
      )}
    </>
  )
}

export function EntranceLayers({
  trails,
  entrance: e,
  open,
}: {
  trails: TrailData
  entrance: Entrance
  open: () => void
}) {
  const { map, isLoaded } = useMap()
  const data = useMemo<Lines>(
    () => ({ type: 'FeatureCollection', features: [line(e.room, [e.tip, e.stop.coordinate])] }),
    [e],
  )
  useEffect(() => {
    if (!map || !isLoaded) return
    function fitGap() {
      if (!map) return
      const h = map.getContainer().clientHeight
      map.fitBounds(extent([e.tip, e.stop.coordinate]), {
        maxZoom: 20,
        duration: 0,
        pitch: 0,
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
  return (
    <>
      <TraceLines data={trails} dim />
      <MapLineLayer interactive={false} data={data} layerOrder={31} width={8} color="#ffffff" />
      <MapLineLayer interactive={false} data={data} layerOrder={32} width={4} color="#d45505" dashArray={[1.5, 1.8]} />
      <MapMarker longitude={e.tip[0]} latitude={e.tip[1]} anchor={north ? 'bottom' : 'top'}>
        <MarkerContent>
          <Button variant="outline" size="xs" onClick={open}>
            <DoorOpen /> {e.room} · Floor {e.floor}
          </Button>
        </MarkerContent>
      </MapMarker>
      <MapMarker longitude={e.stop.coordinate[0]} latitude={e.stop.coordinate[1]} anchor={north ? 'top' : 'bottom'}>
        <MarkerContent>
          <span className="block rounded-md border bg-background px-2 py-1 text-xs font-semibold shadow">
            Trail {e.trail}
          </span>
        </MarkerContent>
      </MapMarker>
    </>
  )
}
