import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { DoorOpen, Spline } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import { metresPerPixel } from '@/lib/routeTools/geometry'
import { useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import { extent } from './alignment'
import { floorName } from './campus'
import { doorRows, doorwayNear, linkDoorRow, meetDoor, moveDoor, type DoorRow } from './doorDraft'
import { layerShown } from './editor/layers'
import { FitButton } from './FitButton'
import { pathsAt, pathsIn, stretchAt, togglePath } from './manyPaths'
import { cameraTop } from './mobileToolbar'
import {
  addBend,
  allPaths,
  current,
  dropPoint,
  pathLinesNow,
  placeOf,
  spotNear,
  spotPlace,
  type PathDesk,
  type Spot,
} from './pathDraft'
import { PathBox } from './PathBox'
import { finishDrawing } from './PathEditor'
import { campusPalette } from './presentation'
import { snowRoute, spanLines } from './snowDraft'
import { SnowEditLayers, useSnowLines } from './SnowEditLayers'
import { SnowLayers } from './SnowLayers'
import { editorLayersAtom, pickListAtom, type PickItem } from './state/editorView'
import { pathPreviewAtom, pathsAtom, pathToolAtom } from './state/paths'
import { useDark } from './useDark'
import type { XY } from './walking'

/** How close a point has to be let go to join, in pixels. */
const REACH = 12
/** A door's mark is bigger than a point, so it takes hold from further. */
const DOOR_REACH = 18
/** Doors show from this zoom, or sooner while one is being chosen. */
const DOORS = 17
/** Paths this much further from a tap than the nearest one could also have been meant, in pixels. */
const CLOSE = 4
/** Doors this close together on the screen are under one tap. */
const TOGETHER = 14
/** A stretch shorter than this on screen has no + of its own. */
const ROOM = 46
const colours = { chosen: '#ea580c', changed: '#8a86f0', closed: '#94a3b8' }

const collection = (lines: { id: string; at: XY[]; tone?: string }[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: lines.map(({ id, at, tone }) => ({
    type: 'Feature',
    properties: { id, tone },
    geometry: { type: 'LineString', coordinates: at },
  })),
})

/** The paths on the map while they are edited: every one can be chosen, and the chosen one has handles. */
export default function PathEditLayers({ step, onChoose }: { step: 'paths' | 'doors'; onChoose: () => void }) {
  const { data: desk } = useRead(pathsAtom)
  const { data: preview } = useRead(pathPreviewAtom)
  if (!desk || !preview) return null
  return (
    <Layers
      step={step}
      desk={desk}
      changed={preview.changed}
      nameOf={(id) => desk.edits.paths[id]?.name ?? preview.network.nameOf(id)}
      onChoose={onChoose}
    />
  )
}

function Layers({
  step,
  desk,
  changed,
  nameOf,
  onChoose,
}: {
  step: 'paths' | 'doors'
  desk: PathDesk
  changed: string[]
  nameOf: (id: string) => string
  onChoose: () => void
}) {
  const doorsOn = layerShown(useAtomValue(editorLayersAtom), step, 'doors')
  const setPicks = useAtomSet(pickListAtom)
  const act = useAtomSet(pathsAtom)
  const [tool, setTool] = useAtom(pathToolAtom)
  const { map, isLoaded } = useMap()
  const dark = useDark()
  const palette = campusPalette(dark)
  const { path, node: point, draw, join, show, connect, many, snow } = tool
  const [zoom, setZoom] = useState(17)
  const [refit, setRefit] = useState(0)
  /** The point under the finger, and what it would join. */
  const [drag, setDrag] = useState<{ node?: string; beside?: [string, string]; at: XY; join?: XY }>()
  const dragged = useRef(0)
  const reach = () => (map ? REACH * metresPerPixel(map.getCenter().lat, map.getZoom()) : 0)

  const places = useMemo(
    () => (id: string) => pathLinesNow(desk, id).map((line) => line.map((n) => placeOf(desk, n)!)),
    [desk],
  )
  const priorities = useSnowLines(desk, nameOf)
  // With one path open its own priorities show, so that a change made in its form does.
  const shown = useMemo(
    () =>
      snow
        ? priorities
        : { ...priorities, features: priorities.features.filter((f) => path && f.properties.id === path) },
    [priorities, snow, path],
  )
  const framing = useEffectEvent(() => {
    const cleared = snow?.id ? snowRoute(desk, snow.id, nameOf) : undefined
    if (cleared) return spanLines(desk, cleared, snow).flat()
    const own = tool.at ?? (path ? [path] : (many ?? [])).flatMap((id) => places(id).flat())
    return own.length ? own : allPaths(desk).flatMap((id) => places(id).flat())
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    map.fitBounds(extent(framing()), {
      duration: 0,
      bearing: 0,
      maxZoom: 20,
      padding: { top: cameraTop(map.getContainer(), 110, 0.22), bottom: 90, left: 48, right: 55 },
    })
  }, [map, isLoaded, tool.show, refit])
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => setZoom(map.getZoom())
    read()
    map.on('zoomend', read)
    return () => void map.off('zoomend', read)
  }, [map, isLoaded])

  const { all, links, closed, tappable } = useMemo(() => {
    const marked = new Set(changed)
    const now = current(desk)
    const at = (e: { from: string; to: string }) => [now.nodes[e.from].coordinate, now.nodes[e.to].coordinate]
    return {
      all: collection(
        now.edges.flatMap((e) =>
          e.sourceRoute ? [{ id: e.id, at: at(e), tone: marked.has(e.sourceRoute) ? 'changed' : 'path' }] : [],
        ),
      ),
      links: collection(now.edges.flatMap((e) => (e.sourceRoute ? [] : [{ id: e.id, at: at(e) }]))),
      closed: collection(
        allPaths(desk).flatMap((id) => (desk.edits.paths[id]?.closed ? places(id).map((at) => ({ id, at })) : [])),
      ),
      tappable: collection(allPaths(desk).flatMap((id) => places(id).map((at) => ({ id, at })))),
    }
  }, [desk, changed, places])
  const doors = useMemo(() => doorRows(desk), [desk])
  const drawing = !!draw
  const doorsShown =
    ((zoom < DOORS || !doorsOn) && !connect) || snow ? [] : doors.filter((row) => row.path || connect || draw || drag)
  const chosen = useMemo(() => {
    if (!path)
      return {
        line: collection((many ?? []).flatMap((id) => places(id).map((at) => ({ id, at })))),
        stretch: collection([]),
      }
    const edge = tool.edge ? current(desk).edges.find((e) => e.id === tool.edge) : undefined
    return {
      line: collection(places(path).map((at) => ({ id: path, at }))),
      stretch: collection(edge ? [{ id: edge.id, at: [placeOf(desk, edge.from)!, placeOf(desk, edge.to)!] }] : []),
    }
  }, [desk, path, many, tool.edge, places])
  /** The stretches either side of the point being dragged. */
  const moving = useMemo(() => {
    if (!drag) return collection([])
    const ends = drag.beside
      ? drag.beside
      : current(desk).edges.flatMap((e) =>
          e.sourceRoute ? (e.from === drag.node ? [e.to] : e.to === drag.node ? [e.from] : []) : [],
        )
    return collection(ends.map((n) => ({ id: n, at: [placeOf(desk, n)!, drag.join ?? drag.at] })))
  }, [desk, drag])

  const handles = useMemo(() => {
    if (!path || draw) return { points: [], middles: [] }
    const now = current(desk)
    const edges = now.edges.filter((e) => e.sourceRoute === path)
    const { x_m_per_degree: mx, y_m_per_degree: my } = now.projection
    const metres = metresPerPixel(placeOf(desk, now.anchors.P01)?.[1] ?? 53.9, zoom)
    const meets = (node: string) => now.edges.some((e) => e.sourceRoute !== path && (e.from === node || e.to === node))
    return {
      points: [...new Set(pathLinesNow(desk, path).flat())].map((node) => ({
        node,
        at: placeOf(desk, node)!,
        held: desk.held.nodes.has(node),
        shared: meets(node),
      })),
      middles: edges.flatMap((e) => {
        const [a, b] = [placeOf(desk, e.from)!, placeOf(desk, e.to)!]
        if (desk.held.edges.has(e.id) || Math.hypot((b[0] - a[0]) * mx, (b[1] - a[1]) * my) / metres < ROOM) return []
        return [
          { edge: e.id, beside: [e.from, e.to] as [string, string], at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as XY },
        ]
      }),
    }
  }, [desk, path, draw, zoom])

  /** What a point let go here would join, unless it is to stay on its own. */
  function landing(at: XY, except?: { path?: string; node?: string }): Spot | undefined {
    const door = join && zoom >= DOORS ? doorwayNear(desk, at, (reach() * DOOR_REACH) / REACH) : undefined
    if (door) return door
    const spot = join ? spotNear(desk, at, reach(), except) : { at }
    return 'node' in spot || 'edge' in spot ? spot : undefined
  }
  /** Where paths meet, a point goes onto a doorway but never onto another path. */
  function onto(at: XY, node: string, shared: boolean) {
    const spot = landing(at, { path, node })
    return shared && !(spot && 'door' in spot) ? undefined : spot
  }
  /** A tap on a path: chooses it, or its stretch there once it is chosen. With Shift, or while several are chosen, adds it. */
  function choosePath(id: string, at: XY | null, shift: boolean) {
    if (many || shift) {
      setTool({ join, show, many: togglePath(many ?? (path ? [path] : []), id) })
      return onChoose()
    }
    const edge = id === path && at ? stretchAt(desk, id, at) : undefined
    setTool({ join, show, path: id, edge })
    onChoose()
  }
  function tapPath(id: string, { lngLat: at, shiftKey }: { lngLat: [number, number] | null; shiftKey: boolean }) {
    const pixel = reach() / REACH
    const under = at ? pathsAt(desk, at, reach(), CLOSE * pixel) : [id]
    offer(
      under.map((path) => ({
        id: path,
        kind: 'Path',
        name: nameOf(path),
        detail: [path, desk.edits.paths[path]?.closed && 'Closed', many?.includes(path) && 'Chosen']
          .filter(Boolean)
          .join(' · '),
        icon: Spline,
        open: () => choosePath(path, at, shiftKey),
      })),
      at,
      () => choosePath(under[0] ?? id, at, shiftKey),
    )
  }
  /** Asks which was meant when a tap is on several things. */
  function offer(items: PickItem[], at: XY | null, only: () => void) {
    if (at && items.length > 1) setPicks({ at, items })
    else {
      setPicks(undefined)
      only()
    }
  }
  function chooseDoor(row: DoorRow) {
    if (connect && path && point) {
      act({ edit: (now) => linkDoorRow(now, row, point) })
      setTool({ join, show, path, node: point })
    } else setTool({ join, show, path: row.path, node: row.to })
    onChoose()
  }
  function tapDoor(row: DoorRow) {
    const here = map?.project(row.door)
    const under = doorsShown.filter(({ door }) => here && map!.project(door).dist(here) <= TOGETHER)
    offer(
      under.map((other) => ({
        id: other.room,
        kind: 'Door',
        name: other.room,
        detail: [floorName(other.floor), other.path && nameOf(other.path)].filter(Boolean).join(' · '),
        icon: DoorOpen,
        open: () => chooseDoor(other),
      })),
      row.door,
      () => chooseDoor(row),
    )
  }
  function finish() {
    finishDrawing(desk, tool, act, setTool)
    onChoose()
  }
  const shared = { sourceTolerance: 0, interactive: false } as const
  return (
    <>
      <MapLineLayer
        {...shared}
        data={all}
        sourceKey="path-edit"
        layerOrder={20}
        color={dark ? '#0b1f22' : '#ffffff'}
        width={5.5}
        opacity={0.85}
      />
      <MapLineLayer
        {...shared}
        data={all}
        sourceKey="path-edit"
        layerOrder={21}
        color={['match', ['get', 'tone'], 'changed', colours.changed, palette.path]}
        width={3}
      />
      {shown.features.length > 0 && !draw && <SnowLayers data={shown} order={snow ? 31 : 25} quiet />}
      {snow && (
        <SnowEditLayers desk={desk} nameOf={nameOf} pixel={() => reach() / REACH} offer={offer} onChoose={onChoose} />
      )}
      <MapLineLayer {...shared} data={links} layerOrder={22} color={palette.path} width={2} dashArray={[1, 1.4]} />
      <MapLineLayer {...shared} data={closed} layerOrder={22} color={colours.closed} width={3} dashArray={[2, 1.6]} />
      <MapLineLayer
        {...shared}
        data={chosen.line}
        layerOrder={30}
        color={colours.chosen}
        width={5}
        opacity={drag ? 0.45 : 1}
      />
      <MapLineLayer {...shared} data={chosen.stretch} layerOrder={31} color={dark ? '#ffffff' : '#0f172a'} width={7} />
      <MapLineLayer {...shared} data={moving} layerOrder={32} color={colours.chosen} width={3} dashArray={[2, 1]} />
      {!draw && !snow && (
        <MapLineLayer
          data={tappable}
          layerOrder={42}
          sourceTolerance={0}
          color="#000000"
          width={15}
          opacity={0}
          onFeatureClick={tapPath}
        />
      )}
      {draw && (
        <MapSketchDraft
          shape="line"
          points={draw.spots.map((spot) => spotPlace(desk, spot)).filter((at) => at !== undefined)}
          onAdd={(point) => {
            const at: XY = [point[0], point[1]]
            setTool({ ...tool, draw: { ...draw, spots: [...draw.spots, landing(at) ?? { at }] } })
          }}
          onRemoveLast={() => {
            if (draw.spots.length > (draw.end ? 1 : 0))
              setTool({ ...tool, draw: { ...draw, spots: draw.spots.slice(0, -1) } })
          }}
          onFinish={finish}
          color={colours.chosen}
          testId="path-draft"
        />
      )}
      {handles.middles.map(({ edge, beside, at }) => (
        <MapMarker
          key={edge}
          longitude={at[0]}
          latitude={at[1]}
          draggable
          onDrag={({ lng, lat }) => {
            const door = landing([lng, lat])
            setDrag({ beside, at: [lng, lat], join: door && 'door' in door ? door.at : undefined })
          }}
          onDragEnd={({ lng, lat }) => {
            dragged.current = Date.now()
            setDrag(undefined)
            const spot = landing([lng, lat])
            const door = spot && 'door' in spot ? spot : undefined
            const { edits, node } = addBend(desk, edge, door?.at ?? [lng, lat])
            act({ edit: () => (door?.door && node ? meetDoor({ ...desk, edits }, door.door, node) : edits) })
            setTool({ join, show, path, node })
          }}
          onClick={() => {
            if (Date.now() - dragged.current < 250) return
            const { edits, node } = addBend(desk, edge, at)
            act({ edit: () => edits })
            setTool({ join, show, path, node })
          }}
        >
          <MarkerContent>
            <div
              role="button"
              aria-label="Add a point here"
              data-testid="path-middle"
              className="flex size-4 cursor-grab items-center justify-center rounded-full border border-foreground/40 bg-background/90 text-xs leading-none text-foreground shadow-sm"
            >
              +
            </div>
          </MarkerContent>
        </MapMarker>
      ))}
      {handles.points.map(({ node, at, held, shared }) => (
        <MapMarker
          key={node}
          longitude={at[0]}
          latitude={at[1]}
          draggable={!held}
          onDrag={({ lng, lat }) => {
            const to: XY = [lng, lat]
            const spot = onto(to, node, shared)
            setDrag({ node, at: to, join: spot && spotPlace(desk, spot) })
          }}
          onDragEnd={({ lng, lat }) => {
            dragged.current = Date.now()
            setDrag(undefined)
            const to: XY = [lng, lat]
            const spot = onto(to, node, shared)
            const door = spot && 'door' in spot ? spot : undefined
            act({
              edit: (now) => {
                const edits = dropPoint(now, path!, node, door?.at ?? to, door ? undefined : spot)
                return door?.door ? meetDoor({ ...now, edits }, door.door, node) : edits
              },
            })
            setTool({ join, show, path, node: door && node })
          }}
          onClick={() => {
            // A drag ends with a click on the handle.
            if (Date.now() - dragged.current < 250) return
            setTool({ join, show, path, node: tool.node === node ? undefined : node })
            onChoose()
          }}
        >
          <MarkerContent>
            <div
              role="button"
              aria-label={held ? 'Fixed point' : shared ? 'Point where paths meet' : 'Point'}
              aria-pressed={tool.node === node}
              data-testid="path-point"
              className={cn(
                'size-3.5 border-2 border-white shadow-md',
                held ? 'rounded-sm' : 'cursor-grab rounded-full',
                tool.node === node && 'size-5 ring-2 ring-foreground',
              )}
              style={{ backgroundColor: held ? '#475569' : shared ? '#1457ee' : colours.chosen }}
            />
          </MarkerContent>
        </MapMarker>
      ))}
      {doorsShown.map((row) => (
        <MapMarker
          // A marker reads its class once, so it is another one while a line is drawn.
          key={row.room + (drawing ? ' drawing' : '')}
          longitude={row.door[0]}
          latitude={row.door[1]}
          // While a line is drawn, every tap is its next point.
          className={drawing ? 'pointer-events-none' : undefined}
          draggable={row.state === 'added' && !connect && !drawing}
          onDragEnd={({ lng, lat }) => {
            dragged.current = Date.now()
            act({ edit: (now) => moveDoor(now, row.room, [lng, lat]) })
          }}
          onClick={() => {
            if (Date.now() - dragged.current < 250) return
            tapDoor(row)
          }}
        >
          <MarkerContent>
            <div
              role="button"
              aria-label={(connect ? 'Connect door ' : 'Door ') + row.room + ', ' + floorName(row.floor)}
              title={row.room}
              data-testid="path-door"
              className={cn(
                'flex size-6 items-center justify-center rounded border border-white bg-teal-700 text-white shadow-md',
                row.state === 'off' && 'bg-slate-500',
                (connect || (point && row.to === point)) && 'ring-2 ring-foreground',
              )}
            >
              <DoorOpen className="size-3.5" />
            </div>
          </MarkerContent>
        </MapMarker>
      ))}
      {drag?.join && (
        <MapMarker longitude={drag.join[0]} latitude={drag.join[1]} className="pointer-events-none">
          <MarkerContent>
            <div data-testid="path-join" className="size-7 rounded-full border-4 border-blue-600 bg-blue-600/20" />
          </MarkerContent>
        </MapMarker>
      )}
      {!draw && !snow && (
        <PathBox
          onBox={(corners) => {
            const found = pathsIn(desk, corners)
            setPicks(undefined)
            if (!found.length) return
            setTool({ join, show, many: [...new Set([...(many ?? (path ? [path] : [])), ...found])] })
            onChoose()
          }}
        />
      )}
      <FitButton
        label={path || snow?.id ? 'Fit this path' : many?.length ? 'Fit these paths' : 'Fit all paths'}
        onClick={() => {
          setTool({ ...tool, at: undefined })
          setRefit((i) => i + 1)
        }}
      />
    </>
  )
}
