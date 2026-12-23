import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openingView } from '@/lib/forestry/myDefaults/web'
import type { MapMouseEvent, MapTouchEvent, StyleSpecification } from 'maplibre-gl'
import { MapLocate } from '@/components/ui/map-locate'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { keepsView } from '@/components/ui/map-carrier'
import { MapCircleLayer, MapFillLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import {
  editVertex,
  finishSketch,
  geometryHandles,
  snapCoordinate,
  type Surface,
  type Coordinate,
  type Path,
} from '@pgmaps/geo-toolkit/editing'
import { STREAM_COLOR, type CarriedGround } from '@/lib/forestry/openGround/carry'
import { replace, type Project, type Problem } from './model'
import { OpeningWidthStrip } from './OpeningWidth'
import { GroundOverlays, useGroundOverlays } from '@/components/ui/map-ground-overlays'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import { MapBasemapControl, IMAGERY_BASEMAPS, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { useOnline } from '@/lib/offline/useOnline'
import { keepAttributionFolded } from '@/components/ui/map-attribution'
import { onMap, projected } from './projection'

export type Tool = 'block' | 'road' | 'temporary' | 'reshape' | 'move' | 'pick' | 'idle'
export type Focus = (Surface | Path | GeoJSON.Point)[]
type Props = {
  original: Surface[]
  satellite: boolean
  setSatellite: (value: boolean) => void
  undoPoint: () => void
  table: MapTableController
  locked: boolean
  project: Project
  focus: Focus
  problems: Problem[]
  tool: Tool
  selectedLines: string[]
  points: Coordinate[]
  snap: boolean
  vertex: number
  faces: Surface[]
  chosen: number[]
  onPoint: (point: Coordinate) => void
  onFinish: () => void
  onVertex: (index: number) => void
  /** A corner dragged to a new place. */
  onCorner: (index: number, point: Coordinate) => void
  /** The active boundary before this change. */
  ground: Surface | null
  changed: boolean
  limit: string
  setLimit: (value: string) => void
  finish?: { label?: string; apply?: () => void; cancel: () => void }
  onSelect: (id: string) => void
  onReference: (id: string) => void
  onFace: (index: number) => void
  /** Ground that is not open, brought from the open ground map. */
  closed?: CarriedGround
}
function fc(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features }
}
function feature(geometry: GeoJSON.Geometry, id: string, color?: string): GeoJSON.Feature {
  return { type: 'Feature', geometry, properties: { id, color } }
}
function point(coordinates: Coordinate): GeoJSON.Point {
  return { type: 'Point', coordinates }
}
const color = ['get', 'color']
const fallback: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e6ece7' } }],
}
const fallbackStyles = { light: fallback, dark: fallback }

function Capture({
  focus,
  onFinish,
  onPoint,
  tool,
  points,
  undoPoint,
  snaps,
}: Pick<Props, 'focus' | 'onFinish' | 'onPoint' | 'tool' | 'points' | 'undoPoint'> & { snaps: GeoJSON.Geometry[] }) {
  const { map, isLoaded } = useMap()
  const framed = useRef(false)
  useEffect(() => {
    if (!isLoaded || !map || !focus.length) return
    const opening = !framed.current
    framed.current = true
    if (opening && keepsView(map, focus.map(onMap))) return
    const bounds: [number, number, number, number] = [180, 90, -180, -90]
    for (const g of focus)
      for (const {
        point: [x, y],
      } of geometryHandles(onMap(g)).vertices) {
        bounds[0] = Math.min(bounds[0], x)
        bounds[1] = Math.min(bounds[1], y)
        bounds[2] = Math.max(bounds[2], x)
        bounds[3] = Math.max(bounds[3], y)
      }
    // Clear of the map's own buttons.
    map.fitBounds(bounds, { padding: { top: 48, bottom: 48, left: 32, right: 72 }, maxZoom: 17, duration: 200 })
  }, [focus, map, isLoaded])
  const add = useCallback(
    (point: Coordinate) =>
      onPoint(map && snaps.length ? snapCoordinate(point, snaps, (c) => map.project(c), 10) : point),
    [map, snaps, onPoint],
  )
  useEffect(() => {
    if (!map || !isLoaded || tool !== 'move') return
    const canvas = map.getCanvas()
    const previous = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const move = (event: MapMouseEvent) => add([event.lngLat.lng, event.lngLat.lat])
    map.on('click', move)
    return () => {
      map.off('click', move)
      canvas.style.cursor = previous
    }
  }, [map, isLoaded, tool, add])
  if (tool !== 'road' && tool !== 'temporary' && tool !== 'block') return null
  return (
    <MapSketchDraft
      shape={tool === 'block' ? 'polygon' : 'line'}
      points={points}
      onAdd={add}
      onFinish={onFinish}
      onRemoveLast={undoPoint}
      color="#0f766e"
    />
  )
}

/** Pixels round a corner that take hold of it. */
const REACH = { mouse: 10, touch: 24 }

/** Lets a corner be dragged by mouse or finger. The map stays still meanwhile. */
function DragCorners({
  corners,
  snaps,
  onDrag,
  onDrop,
}: {
  corners: GeoJSON.FeatureCollection
  snaps: GeoJSON.Geometry[]
  onDrag: (index: number, point: Coordinate) => void
  onDrop: (index: number, point: Coordinate | null) => void
}) {
  const { map, isLoaded } = useMap()
  const latest = useRef({ corners, snaps, onDrag, onDrop })
  useEffect(() => {
    latest.current = { corners, snaps, onDrag, onDrop }
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    const canvas = map.getCanvas()
    let held = -1
    let where: Coordinate | null = null
    let frame = 0
    const cornerAt = ({ point }: MapMouseEvent | MapTouchEvent, reach: number) => {
      let nearest = -1
      latest.current.corners.features.forEach(({ geometry }, i) => {
        const at = map.project((geometry as GeoJSON.Point).coordinates as Coordinate)
        const d = Math.hypot(at.x - point.x, at.y - point.y)
        if (d <= reach) [nearest, reach] = [i, d]
      })
      return nearest
    }
    const take = (event: MapMouseEvent | MapTouchEvent, reach: number) => {
      const at = cornerAt(event, reach)
      if (at < 0) return
      event.preventDefault()
      held = at
      canvas.style.cursor = 'grabbing'
    }
    const down = (event: MapMouseEvent) => event.originalEvent.button === 0 && take(event, REACH.mouse)
    const touch = (event: MapTouchEvent) => (event.points.length === 1 ? take(event, REACH.touch) : letGo())
    const move = (event: MapMouseEvent | MapTouchEvent) => {
      if (held < 0) return
      event.preventDefault()
      const { snaps, onDrag } = latest.current
      const to: Coordinate = [event.lngLat.lng, event.lngLat.lat]
      where = snaps.length ? snapCoordinate(to, snaps, (c) => map.project(c), 10) : to
      // Once a frame, however often the pointer reports.
      frame ||= requestAnimationFrame(() => {
        frame = 0
        if (held >= 0 && where) onDrag(held, where)
      })
    }
    const letGo = () => {
      if (held < 0) return
      cancelAnimationFrame(frame)
      frame = 0
      const [index, point] = [held, where]
      held = -1
      where = null
      canvas.style.cursor = ''
      latest.current.onDrop(index, point)
    }
    map.on('mousedown', down)
    map.on('mousemove', move)
    map.on('touchstart', touch)
    map.on('touchmove', move)
    map.on('touchend', letGo)
    map.on('touchcancel', letGo)
    // Let go outside the map too.
    const { ownerDocument } = canvas
    ownerDocument.addEventListener('mouseup', letGo)
    return () => {
      cancelAnimationFrame(frame)
      canvas.style.cursor = ''
      map.off('mousedown', down)
      map.off('mousemove', move)
      map.off('touchstart', touch)
      map.off('touchmove', move)
      map.off('touchend', letGo)
      map.off('touchcancel', letGo)
      ownerDocument.removeEventListener('mouseup', letGo)
    }
  }, [map, isLoaded])
  return null
}

function FoldedCredits() {
  const { map } = useMap()
  useEffect(() => (map ? keepAttributionFolded(map.getContainer()) : undefined), [map])
  return null
}

export function EditorMap(p: Props) {
  const { tool, points, focus } = p
  const held = p.project.blocks.find((b) => b.id === p.project.active)
  /** The boundary under the pointer while a corner is held. */
  const [live, setLive] = useState<Surface | null>(null)
  const [dragged, setDragged] = useState(-1)
  const moving = tool === 'reshape' ? live : null
  const project = useMemo(
    () => (moving && held ? replace(p.project, { ...held, geometry: moving }) : p.project),
    [p.project, held, moving],
  )
  const drag = (index: number, to: Coordinate) => {
    const corner = held?.geometry && geometryHandles(held.geometry).vertices[index]
    if (!corner) return
    const point = projected({ type: 'Point', coordinates: to }).coordinates as Coordinate
    setDragged(index)
    setLive(editVertex(held.geometry!, corner.address, point, 'planar') as Surface)
  }
  const drop = (index: number, to: Coordinate | null) => {
    setLive(null)
    if (to) p.onCorner(index, to)
  }
  const sketched = useMemo(() => {
    if (tool !== 'block' || points.length < 3) return null
    try {
      return projected(finishSketch(points, 'Polygon'))
    } catch {
      return null
    }
  }, [tool, points])
  const active = project.blocks.find((b) => b.id === project.active)
  const measured = tool === 'reshape' || tool === 'move' || p.changed ? active?.geometry : sketched
  const { blocks, refs, units, lines, snaps, vertices } = useMemo(() => {
    const blocks = project.blocks.flatMap((b) =>
      b.geometry ? [feature(onMap(b.geometry), b.id, b.id === project.active ? '#047857' : '#2563eb')] : [],
    )
    const refs = project.references.map((r) => feature(onMap(r.geometry), r.id))
    const lines = project.lines.map((l) =>
      feature(
        onMap(l.geometry),
        l.id,
        l.temporary ? '#9333ea' : p.selectedLines.includes(l.id) ? '#c2410c' : '#64748b',
      ),
    )
    const units = project.blocks.flatMap((b) =>
      b.units.map((u) =>
        feature(
          onMap(u.geometry),
          b.id + '/' + u.id,
          u.code === 'PROD' ? '#16a34a' : u.code === 'NPPERMACC' ? '#f59e0b' : '#8b5cf6',
        ),
      ),
    )
    const vertices =
      active?.geometry && (tool === 'reshape' || tool === 'move')
        ? geometryHandles(onMap(active.geometry)).vertices
        : []
    const snaps = p.snap
      ? [
          ...blocks.filter((b) => (tool !== 'move' && tool !== 'reshape') || b.properties?.id !== project.active),
          ...refs,
          ...lines,
        ].map((f) => f.geometry)
      : []
    return {
      blocks: fc(blocks),
      refs: fc(refs),
      units: fc(units),
      lines: fc(lines),
      snaps,
      vertices: fc(vertices.map((v, i) => feature(point(v.point), String(i)))),
    }
  }, [project, p.snap, p.selectedLines, tool, active])
  const issues = useMemo(() => p.problems.map((i, j) => feature(onMap(i.geometry), String(j))), [p.problems])
  const previous = useMemo(
    () =>
      fc(
        p.original.map((g, i) => {
          const shape = onMap(g)
          return feature(
            {
              type: 'MultiLineString',
              coordinates: shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat(),
            },
            String(i),
          )
        }),
      ),
    [p.original],
  )
  const [view] = useState(() => openingView({ center: [-122.75, 53.88], zoom: 10 }))
  const under = useGroundOverlays('pgmaps-cutblocks-ground')
  // No imagery is kept for offline use, and an empty map says nothing.
  const online = useOnline()
  const satellite = p.satellite && online
  const choosing = p.faces.length > 0
  const selecting = tool === 'idle' && !choosing && !p.locked
  return (
    <Map
      {...view}
      shared={{}}
      deferResize={p.table.deferResize}
      fallbackStyles={fallbackStyles}
      controls={
        <MapControls position="top-right" showCompass showFullscreen>
          <MapLocate />
          <MapBasemapControl
            choices={IMAGERY_BASEMAPS}
            value={satellite ? 'satellite' : 'map'}
            onChange={(value) => p.setSatellite(value === 'satellite')}
            overlays={under.overlays}
          >
            {under.choice}
          </MapBasemapControl>
        </MapControls>
      }
    >
      <MapTableBridge table={p.table} />
      <SatelliteImagery visible={satellite} />
      {/* Imagery adds two lines of credits, enough to cover the scale and coordinates. */}
      <FoldedCredits />
      <GroundOverlays {...under.drawn} imagery={satellite} />
      {p.closed && (
        <>
          <MapImageLayer
            image={p.closed.picture}
            coordinates={p.closed.corners as React.ComponentProps<typeof MapImageLayer>['coordinates']}
            opacity={0.45}
            resampling="nearest"
          />
          <MapLineLayer data={p.closed.streams} color={STREAM_COLOR} width={1.5} interactive={false} />
        </>
      )}
      <Capture {...{ tool, focus, snaps, points }} undoPoint={p.undoPoint} onFinish={p.onFinish} onPoint={p.onPoint} />
      {tool === 'reshape' && <DragCorners corners={vertices} snaps={snaps} onDrag={drag} onDrop={drop} />}
      <MapFillLayer
        data={refs}
        fillColor="#7c3aed"
        lineColor="#7c3aed"
        lineWidth={2}
        fillOpacity={0.16}
        onFeatureClick={tool === 'pick' ? p.onReference : undefined}
      />
      {/* A dark outline is lost on imagery of dark forest, so it gets a white edge there. */}
      <MapLineLayer data={blocks} color="#ffffff" width={6} opacity={satellite ? 0.9 : 0} interactive={false} />
      <MapFillLayer
        data={blocks}
        fillColor={color}
        lineColor={color}
        lineWidth={2}
        lineOpacity={1}
        fillOpacity={choosing ? 0.05 : 0.22}
        onFeatureClick={selecting ? p.onSelect : undefined}
        selectedId={project.active || null}
        selectionColor="#065f46"
        selectionWidth={3}
      />
      <MapFillLayer data={units} fillColor={color} fillOpacity={0.58} lineWidth={1.3} lineColor={color} />
      <MapFillLayer
        data={fc(p.faces.map((g, i) => feature(onMap(g), String(i), p.chosen.includes(i) ? '#0d9488' : '#d97706')))}
        lineColor="#1e293b"
        lineWidth={2}
        fillColor={color}
        fillOpacity={0.64}
        onFeatureClick={choosing ? (id) => p.onFace(Number(id)) : undefined}
      />
      <MapLineLayer data={lines} color={color} width={2.5} opacity={1} interactive={false} />
      <MapLineLayer data={previous} color="#334155" width={2.5} dashArray={[3, 2]} interactive={false} />
      <MapFillLayer
        data={fc(issues.filter((f) => f.geometry.type !== 'Point'))}
        fillColor="#e11d48"
        lineColor="#be123c"
        fillOpacity={0.65}
        lineWidth={3}
        lineOpacity={1}
      />
      <MapCircleLayer
        data={fc(issues.filter((f) => f.geometry.type === 'Point'))}
        color="#be123c"
        radius={9}
        strokeWidth={2}
        strokeColor="#ffffff"
      />
      <MapCircleLayer
        data={vertices}
        color="#0e7490"
        radius={5}
        strokeColor="#ffffff"
        strokeWidth={1.5}
        selectedId={String(moving ? dragged : p.vertex)}
        selectionColor="#f97316"
        onFeatureClick={tool === 'reshape' ? (id) => p.onVertex(Number(id)) : undefined}
      />
      {measured && (
        <OpeningWidthStrip
          shape={measured}
          ground={tool === 'block' ? null : p.ground}
          limit={p.limit}
          setLimit={p.setLimit}
          finish={p.finish}
        />
      )}
      <MapScaleBar />
    </Map>
  )
}
