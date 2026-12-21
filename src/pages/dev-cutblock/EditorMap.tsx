import { useEffect, useMemo } from 'react'
import type { MapMouseEvent, StyleSpecification } from 'maplibre-gl'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { geometryHandles, snapCoordinate, type Surface, type Coordinate, type Path } from '@pgmaps/geo-toolkit/editing'
import type { Project, Problem } from './model'
import { initialLidarStyle } from '../dev-lidar/basemaps'
import { onMap } from './projection'

export type Tool = 'block' | 'road' | 'temporary' | 'reshape' | 'move' | 'pick' | 'idle'
export type Focus = (Surface | Path | GeoJSON.Point)[]
type Props = {
  original: Surface[]
  satellite: boolean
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
const imagery = initialLidarStyle('satellite')
const satelliteStyles = { light: imagery, dark: imagery }
const fallbackStyles = { light: fallback, dark: fallback }

function Capture({
  focus,
  onFinish,
  onPoint,
  tool,
  snaps,
}: {
  focus: Focus
  onFinish: () => void
  onPoint: Props['onPoint']
  tool: Tool
  snaps: GeoJSON.Geometry[]
}) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!isLoaded || !map || !focus.length) return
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
  useEffect(() => {
    if (!isLoaded || !map || tool === 'idle' || tool === 'pick' || tool === 'reshape') return
    const zoom = map.doubleClickZoom.isEnabled()
    map.doubleClickZoom.disable()
    const canvas = map.getCanvas()
    canvas.style.cursor = 'crosshair'
    function click(event: MapMouseEvent) {
      if (event.originalEvent.detail > 1) return
      const p: Coordinate = [event.lngLat.lng, event.lngLat.lat]
      onPoint(snaps.length ? snapCoordinate(p, snaps, (c) => map!.project(c), 10) : p)
    }
    function end(e: MapMouseEvent) {
      e.preventDefault()
      if (tool !== 'move') onFinish()
    }
    map.on('click', click)
    map.on('dblclick', end)
    return () => {
      map.off('click', click)
      map.off('dblclick', end)
      if (zoom) map.doubleClickZoom.enable()
      canvas.style.cursor = ''
    }
  }, [isLoaded, map, onPoint, onFinish, snaps, tool])
  return null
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
  const choosing = p.faces.length > 0
  const selecting = tool === 'idle' && !choosing && !p.locked
  return (
    <Map
      center={[-122.75, 53.88]}
      zoom={10}
      styles={p.satellite ? satelliteStyles : undefined}
      fallbackStyles={fallbackStyles}
      controls={<MapControls position="top-right" showCompass showFullscreen />}
    >
      <Capture {...{ tool, focus, snaps }} onFinish={p.onFinish} onPoint={p.onPoint} />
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
      <MapLineLayer
        data={fc(points.length > 1 ? [feature({ type: 'LineString', coordinates: points }, 'sketch')] : [])}
        color="#0f766e"
        width={3}
        dashArray={[2, 1]}
        interactive={false}
      />
      <MapCircleLayer
        data={fc(points.map((pt, i) => feature(point(pt), String(i))))}
        color="#0f766e"
        radius={5}
        strokeColor="#ffffff"
        strokeWidth={2}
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
