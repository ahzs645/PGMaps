import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openingView } from '@/lib/forestry/myDefaults/web'
import type { MapMouseEvent, StyleSpecification } from 'maplibre-gl'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { keepsView } from '@/components/ui/map-carrier'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { geometryHandles, snapCoordinate, type Surface, type Coordinate, type Path } from '@pgmaps/geo-toolkit/editing'
import type { Project, Problem } from './model'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import { MapBasemapControl, IMAGERY_BASEMAPS, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { onMap } from './projection'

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
  onSelect: (id: string) => void
  onReference: (id: string) => void
  onFace: (index: number) => void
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
    map.fitBounds(bounds, { padding: 48, maxZoom: 17, duration: 200 })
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

export function EditorMap(p: Props) {
  const { project, tool, points, focus } = p
  const active = project.blocks.find((b) => b.id === project.active)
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
      ? [...blocks.filter((b) => tool !== 'move' || b.properties?.id !== project.active), ...refs, ...lines].map(
          (f) => f.geometry,
        )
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
          <MapBasemapControl
            choices={IMAGERY_BASEMAPS}
            value={p.satellite ? 'satellite' : 'map'}
            onChange={(value) => p.setSatellite(value === 'satellite')}
          />
        </MapControls>
      }
    >
      <MapTableBridge table={p.table} />
      <SatelliteImagery visible={p.satellite} />
      <Capture {...{ tool, focus, snaps, points }} undoPoint={p.undoPoint} onFinish={p.onFinish} onPoint={p.onPoint} />
      <MapFillLayer
        data={refs}
        fillColor="#7c3aed"
        lineColor="#7c3aed"
        lineWidth={2}
        fillOpacity={0.16}
        onFeatureClick={tool === 'pick' ? p.onReference : undefined}
      />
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
        selectedId={String(p.vertex)}
        selectionColor="#f97316"
        onFeatureClick={tool === 'reshape' ? (id) => p.onVertex(Number(id)) : undefined}
      />
      <MapScaleBar />
    </Map>
  )
}
