import { useCallback, useEffect, useMemo, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import { surroundMask } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { MapEffects, type MapEffect } from '@pgmaps/geo-toolkit/map/map-effects'
import { glowingLine, lightBeam, marchingLine, pulseAt } from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { lightPictureColour, usePictureLight } from '@/lib/theme/picture'
import { useMap, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer, MapTerrain } from '@/components/ui/map-layers'
import { SatelliteImagery, type ImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL, MAX_DEM_ZOOM } from '@/lib/forestry/terrain/terrain'
import {
  models,
  schedule,
  sheetCentre,
  type Award,
  type Cell,
  type Grid,
  type Mode,
  type Point,
  type Site,
} from './model'
import { energyMarkers, type EnergyMarker } from './energyMarkers'
import { provinceCamera, labelSpace, siteShape } from './presentation'
import { regionalStops } from './stops'
import { useTurbineSymbols } from './generation/symbols'
import type { Turbine } from './generation/turbine'

const ground = (colour: string, shade: string, opacity: number): maplibregl.StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [
    { type: 'background', id: 'ground', paint: { 'background-color': colour } },
    { type: 'background', id: 'shade', paint: { 'background-color': shade, 'background-opacity': opacity } },
    { type: 'background', id: 'reference', paint: { 'background-opacity': 0 } },
  ],
})
export const styles = { dark: ground('#152229', '#030711', 0.19), light: ground('#e3e9ec', '#ffffff', 0.08) }
/** The relief, the land around B.C. and what is written over the map. */
const DARK_MAP = {
  shadow: '#00020c',
  highlight: '#93afbd',
  outside: '#04070c',
  border: '#8cb7ca',
  power: '#62b8e9',
  ring: '#e4f2fb',
  chosen: '#e9f6ff',
  edge: '#0b1017',
  dam: '#ffca78',
  damEdge: '#171718',
  label: 'rgba(7,13,18,0.93)',
  town: 'rgba(7,13,18,0.66)',
  dot: '#e3ebf0',
  text: '#f6faff',
  townText: '#c0d0db',
  symbol: '#ecf9ff',
  symbolHalo: '#071419',
  river: ['#56c8ee', '#e1faff'],
}
const LIGHT_MAP: typeof DARK_MAP = {
  shadow: '#41586a',
  highlight: '#ffffff',
  outside: '#f4f7f8',
  border: '#5f8294',
  power: '#1b73a6',
  ring: '#ffffff',
  chosen: '#10283d',
  edge: '#ffffff',
  dam: '#a35b05',
  damEdge: '#ffffff',
  label: 'rgba(255,255,255,0.95)',
  town: 'rgba(255,255,255,0.78)',
  dot: '#3f5563',
  text: '#10283d',
  townText: '#3f5563',
  symbol: '#10283d',
  symbolHalo: '#ffffff',
  river: ['#1583b0', '#0b4f74'],
}
type MapInk = typeof DARK_MAP
/** Marks over satellite imagery keep their bright colours: the photo is as dark on either page. */
function useMapInk(satellite: boolean) {
  const light = usePictureLight() && !satellite
  return { light, ink: light ? LIGHT_MAP : DARK_MAP }
}
const dem = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium' as const,
  tileSize: 256,
  maxZoom: MAX_DEM_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}
export const home: Point = [-125, 54.15]
export const places: [string, Point][] = [
  ['Prince George', [-122.75, 53.91]],
  ['Kamloops', [-120.33, 50.68]],
  ['Fort St. John', [-120.85, 56.25]],
  ['Vancouver', [-123.12, 49.28]],
  ['Prince Rupert', [-130.32, 54.31]],
  ['Fort Nelson', [-122.7, 58.8]],
  ['Cranbrook', [-115.77, 49.51]],
  ['Smithers', [-127.17, 54.78]],
  ['Williams Lake', [-122.14, 52.13]],
  ['Revelstoke', [-118.2, 50.99]],
  ['Victoria', [-123.36, 48.43]],
  ['Terrace', [-128.6, 54.52]],
]
export function jump(map: MapRef | null, at: Point | undefined, zoom = 11, oblique = false) {
  if (!map) return
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1150
  map.stop()
  if (at) {
    map.flyTo({ center: at, zoom, pitch: oblique ? 54 : 16, bearing: oblique ? -17 : 0, duration, essential: false })
    return
  }
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  if (!w || !h) return
  const camera = provinceCamera(w, h, map.getVerticalFieldOfView(), oblique)
  map.easeTo({ ...camera, duration })
}
/** Reframe a tilted overview, but preserve a chosen site or manual pan. */
export function tiltMap(map: MapRef, terrain: boolean) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  if (!w || !h) return
  const current = provinceCamera(w, h, map.getVerticalFieldOfView(), !terrain)
  const centre = map.getCenter()
  if (
    Math.abs(map.getZoom() - current.zoom) < 0.01 &&
    Math.abs(centre.lng - current.center[0]) < 0.05 &&
    Math.abs(centre.lat - current.center[1]) < 0.05 &&
    Math.abs(map.getBearing() - current.bearing) < 0.1
  ) {
    jump(map, undefined, undefined, terrain)
  } else map.easeTo({ pitch: terrain ? 50 : 15, duration: 450 })
}
export type Surface = {
  base: ImageryBasemap
  shown: boolean
  terrain: boolean
  labels: boolean
  boundary: boolean
  grid: boolean
  sites: boolean
}
export const initialSurface: Surface = {
  base: 'map',
  shown: true,
  terrain: false,
  labels: true,
  boundary: true,
  grid: true,
  sites: true,
}
const lineData = (paths: Point[][]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: paths.map((coordinates) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates },
  })),
})
export function Landscape({
  surface,
  grid,
  border,
}: {
  surface: Surface
  grid: Grid | null
  border: Point[][] | null
}) {
  const boundary = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!border?.length) return { type: 'FeatureCollection', features: [] }
    const mask = surroundMask(border[0])
    mask.geometry.coordinates.push(...border.slice(1))
    return { type: 'FeatureCollection', features: [mask] }
  }, [border])
  const { ink } = useMapInk(surface.base === 'satellite')
  const power = useMemo(() => lineData(grid?.paths ?? []), [grid])
  return (
    <>
      <MapTerrain
        id="resources"
        dem={dem}
        beforeId="shade"
        exaggeration={1.5}
        hillshade={surface.shown && surface.base === 'map'}
        terrain={surface.terrain}
        hillshadeShadowColor={ink.shadow}
        hillshadeHighlightColor={ink.highlight}
        hillshadeIntensity={0.76}
      />
      <SatelliteImagery visible={surface.shown && surface.base === 'satellite'} beforeId="shade" />
      <MapFillLayer
        data={boundary}
        sourceKey="resource-boundary"
        fillColor={ink.outside}
        fillOpacity={['interpolate', ['linear'], ['zoom'], 5, 0.84, 8, 0]}
        lineColor={ink.border}
        lineOpacity={0.58}
        lineWidth={['interpolate', ['linear'], ['zoom'], 5, 1, 8, 0]}
        visible={surface.boundary}
        interactive={false}
        layerOrder={1}
      />
      <MapLineLayer
        data={power}
        sourceKey="resource-transmission"
        color={ink.power}
        width={['interpolate', ['linear'], ['zoom'], 4, 1, 11, 2.2]}
        opacity={0.82}
        visible={!!grid && surface.grid}
        interactive={false}
        layerOrder={2}
      />
    </>
  )
}

type MarksProps = {
  year: number
  rows: Site[]
  selected?: Site
  choose: (row: Site) => void
  interactive: boolean
  ink: MapInk
}
const sheetLayer = 'resource-mapsheets'
/** Keep the geometry in place. A change of year touches only the affected columns' feature states. */
function Columns({ cells, year, rows, selected, choose, interactive, ink }: MarksProps & { cells: Cell[] }) {
  const { map, isLoaded } = useMap()
  const previous = useRef(new Map<string, string>())
  const current = useRef(new Map<string, Site>())
  const take = useRef(choose)
  const data = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: cells.map(([id, , history]) => {
        const [x, y] = sheetCentre(id)
        const dx = 0.083,
          dy = 0.0415
        return {
          type: 'Feature',
          properties: { id, first: history[0][0] },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [x - dx, y - dy],
                [x + dx, y - dy],
                [x + dx, y + dy],
                [x - dx, y + dy],
                [x - dx, y - dy],
              ],
            ],
          },
        }
      }),
    }),
    [cells],
  )
  useEffect(() => {
    take.current = choose
  }, [choose])
  useEffect(() => {
    if (!map || !isLoaded) return
    map.addSource(sheetLayer, { type: 'geojson', data, promoteId: 'id', tolerance: 0 })
    map.addLayer({
      id: sheetLayer,
      type: 'fill-extrusion',
      source: sheetLayer,
      paint: {
        'fill-extrusion-color': ['coalesce', ['feature-state', 'tint'], 'rgba(0,0,0,0)'],
        'fill-extrusion-height': [
          'interpolate',
          ['linear'],
          ['zoom'],
          5,
          ['coalesce', ['feature-state', 'height'], 0],
          10,
          0,
        ],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 10, 0.38, 13, 0.12],
      },
    })
    previous.current.clear()
    return () => {
      if (!map.getStyle()) return
      if (map.getLayer(sheetLayer)) map.removeLayer(sheetLayer)
      if (map.getSource(sheetLayer)) map.removeSource(sheetLayer)
    }
  }, [map, isLoaded, data])
  const visible = rows.length > 0
  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(sheetLayer)) return
    map.setFilter(sheetLayer, ['<=', ['get', 'first'], visible ? year : 0])
  }, [map, isLoaded, year, visible, data])
  useEffect(() => {
    if (!map || !isLoaded || !map.getSource(sheetLayer)) return
    const latest = new Map<string, string>()
    current.current = new Map(rows.map((row) => [row.id, row]))
    for (const row of rows) {
      const tint = selected?.id === row.id ? ink.chosen : row.tint
      const signature = tint + row.value
      latest.set(row.id, signature)
      if (previous.current.get(row.id) !== signature) {
        map.setFeatureState({ source: sheetLayer, id: row.id }, { tint, height: Number(row.value) * 2 })
      }
    }
    for (const id of previous.current.keys()) {
      if (!latest.has(id)) map.removeFeatureState({ source: sheetLayer, id })
    }
    previous.current = latest
  }, [map, isLoaded, rows, selected, data, ink])
  useEffect(() => {
    if (!map || !isLoaded || !interactive) return
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: true, offset: 12, className: 'rc-tip' })
    const rowAt = (e: maplibregl.MapLayerMouseEvent) => current.current.get(String(e.features?.[0]?.properties.id))
    const click = (e: maplibregl.MapLayerMouseEvent) => {
      const row = rowAt(e)
      if (row) take.current(row)
    }
    const leave = () => {
      popup.remove()
      map.getCanvas().style.cursor = ''
    }
    const move = (e: maplibregl.MapLayerMouseEvent) => {
      const row = rowAt(e)
      if (!row) return leave()
      map.getCanvas().style.cursor = 'pointer'
      popup
        .setLngLat(e.lngLat)
        .setHTML(mapTooltipHtml({ title: row.name, subtitle: row.reading + ' gross', lines: [row.group] }))
        .addTo(map)
    }
    map.on('click', sheetLayer, click)
    map.on('mousemove', sheetLayer, move)
    map.on('mouseleave', sheetLayer, leave)
    map.on('movestart', leave)
    return () => {
      popup.remove()
      if (map.getCanvas()) map.getCanvas().style.cursor = ''
      map.off('click', sheetLayer, click)
      map.off('mousemove', sheetLayer, move)
      map.off('mouseleave', sheetLayer, leave)
      map.off('movestart', leave)
    }
  }, [map, isLoaded, interactive])
  return null
}

function SitePoints({ rows, selected, choose, interactive, ink }: Omit<MarksProps, 'rows'> & { rows: EnergyMarker[] }) {
  const data = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: rows
        .map(({ id, name, group, tint, reading, radius, at, structure }) => ({
          type: 'Feature',
          properties: { id, name, group, tint, reading, radius, structure },
          geometry: { type: 'Point', coordinates: at },
        }))
        .reverse() as GeoJSON.Feature[],
    }),
    [rows],
  )
  return (
    <>
      <MapCircleLayer
        sourceKey="resource-sites"
        data={data}
        color={['get', 'tint']}
        strokeWidth={0}
        radius={['*', ['get', 'radius'], 2.2]}
        opacity={0.09}
        hoverEnabled={false}
        layerOrder={3}
      />
      <MapCircleLayer
        sourceKey="resource-sites"
        data={data}
        color={['get', 'tint']}
        strokeColor={ink.ring}
        radius={['get', 'radius']}
        strokeOpacity={0.73}
        strokeWidth={1}
        layerOrder={4}
        selectedId={selected?.id}
        hoverEnabled={interactive}
        hoverHtml={(p) =>
          mapTooltipHtml({
            title: String(p.name),
            subtitle:
              String(p.group) + (p.structure === 'turbines' ? ' · 2025' : p.structure === 'dams' ? ' · 2026' : ''),
            lines: [String(p.reading)],
          })
        }
        onFeatureClick={
          interactive
            ? (id) => {
                const row = rows.find((item) => item.id === id)
                if (row) choose(row.pick ?? row)
              }
            : undefined
        }
      />
    </>
  )
}

/** Exploration diamonds, smelter squares and the five model sites retain
 * the native circle layer for hit testing, highlighting and tooltips. */
function miningSymbols(rows: Site[], ink: MapInk): MapEffect {
  const sites = rows.filter((row) => models[row.id] || siteShape(row.group))
  return ({ context: ctx, project }) => {
    for (const row of sites) {
      const foot = project(...row.at)
      if (!foot) continue
      const [x, y] = foot
      const shape = siteShape(row.group)
      if (shape) {
        ctx.save()
        ctx.translate(x, y)
        if (shape === 'diamond') ctx.rotate(Math.PI / 4)
        const size = shape === 'diamond' ? 8 : 11
        ctx.fillStyle = row.tint
        ctx.strokeStyle = ink.edge
        ctx.lineWidth = 1.3
        ctx.fillRect(-size / 2, -size / 2, size, size)
        ctx.strokeRect(-size / 2, -size / 2, size, size)
        ctx.restore()
      } else {
        ctx.beginPath()
        ctx.ellipse(x, y, 12, 9, 0, 0, 2 * Math.PI)
        ctx.strokeStyle = row.tint
        ctx.lineWidth = 1.4
        ctx.stroke()
      }
    }
  }
}

/** The crest is a screen symbol at the recorded dam point. Its size and
 * orientation carry no surveyed height, length or flow information. */
function damSymbols(dams: Site[], ink: MapInk): MapEffect {
  return ({ context, project, width, height }) => {
    context.fillStyle = ink.dam
    context.strokeStyle = ink.damEdge
    context.lineWidth = 1.5
    for (const dam of dams) {
      const point = project(...dam.at)
      if (!point) continue
      const [x, y] = point
      if (x < -8 || y < -8 || x > width + 8 || y > height + 8) continue
      context.beginPath()
      context.moveTo(x - 7, y + 4)
      context.lineTo(x - 4, y - 4)
      context.lineTo(x + 4, y - 4)
      context.lineTo(x + 7, y + 4)
      context.closePath()
      context.fill()
      context.stroke()
      context.beginPath()
      for (const dx of [-2, 2]) {
        context.moveTo(x + dx, y - 1)
        context.lineTo(x + dx, y + 4)
      }
      context.stroke()
    }
  }
}

/** Pin first, then featured records, then town names. The shared layout
 * tries several placements so close neighbours can both be identified. */
function captions(
  ink: MapInk,
  focus: Site[],
  placesOn: boolean,
  selected?: Site,
  pinHeight?: () => number,
  mode?: Mode,
): MapEffect {
  return ({ context: ctx, project, width, height, map }) => {
    const visible = map.getZoom() < 9 ? focus.filter((row) => row.id !== selected?.id) : []
    if (selected) visible.unshift(selected)
    const sites = visible.flatMap((row) => {
      const at = project(...row.at)
      return at ? [{ row, at }] : []
    })
    const fit = labelSpace(
      width,
      height,
      sites.map(({ at: [x, y], row }) => {
        const diameter = Math.max(16, row.radius * 2)
        return { x, y, width: diameter, height: diameter }
      }),
    )
    const draw = (x: number, y: number, name: string, row?: Site) => {
      const pin = !!row && row === selected
      const model = row && (mode === 'mines' || mode === 'geology') && models[row.id]
      ctx.font = row ? '600 11px system-ui' : '500 11px system-ui'
      const w = Math.ceil(ctx.measureText(name).width) + 12 + (model ? 24 : 0)
      const windPlant = mode === 'stations' && row?.group === 'Wind'
      const box = fit(x, y, w, windPlant ? 62 : pin ? (pinHeight?.() ?? 47) - 9 : row ? 28 : 17, !row)
      if (!box) return
      const left = box.x - w / 2,
        top = box.y - box.height / 2
      if (row) {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(Math.max(left, Math.min(x, left + w)), Math.max(top, Math.min(y, top + box.height)))
        ctx.strokeStyle = row.tint
        ctx.lineWidth = 1
        ctx.stroke()
      }
      ctx.fillStyle = row ? ink.label : ink.town
      ctx.fillRect(left, top, w, box.height)
      if (row) {
        ctx.fillStyle = row.tint
        ctx.fillRect(left, top, 2, box.height)
      } else {
        ctx.fillStyle = ink.dot
        ctx.beginPath()
        ctx.arc(x, y, 2, 0, 2 * Math.PI)
        ctx.fill()
      }
      ctx.fillStyle = row ? ink.text : ink.townText
      ctx.fillText(name, left + 6, top + 13)
      if (model) {
        ctx.fillStyle = '#9adeff'
        ctx.fillRect(left + w - 24, top + 2, 22, 15)
        ctx.font = '650 10px system-ui'
        ctx.fillStyle = '#092333'
        ctx.fillText('3D', left + w - 20, top + 13)
      }
    }
    for (const { row, at } of sites) {
      const label = mode === 'stations' && width >= 660 ? row.name + ' · ' + row.reading : row.name
      draw(at[0], at[1], label, row)
    }
    if (placesOn)
      for (const [name, point] of places) {
        const at = project(...point)
        if (at) draw(at[0], at[1], name)
      }
  }
}
/** An energy-source symbol above the selected community. Its size and
 * animation are independent of turbine dimensions, weather and output. */
function awardSymbol(project: Award, ink: MapInk): MapEffect {
  return ({ context: ctx, project: pixel, time }) => {
    const point = pixel(...project.at)
    if (!point) return
    ctx.translate(point[0], point[1] - 85)
    ctx.lineCap = 'round'
    ctx.shadowColor = ink.symbolHalo
    ctx.shadowBlur = 4
    ctx.lineWidth = 2
    ctx.strokeStyle = ink.symbol
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(0, 25)
    ctx.stroke()
    if (project.kind === 'Wind') {
      ctx.rotate(time * 0.75)
      ctx.fillStyle = ink.symbol
      for (let i = 0; i < 3; i++) {
        ctx.rotate((2 * Math.PI) / 3)
        ctx.beginPath()
        ctx.moveTo(-1, 0)
        ctx.lineTo(-2.5, -6)
        ctx.lineTo(0, -19)
        ctx.lineTo(1, 0)
        ctx.fill()
      }
    } else {
      ctx.transform(1, 0, -0.23, 1, 0, 0)
      ctx.fillStyle = '#12324b'
      ctx.fillRect(-18, -8, 36, 16)
      ctx.lineWidth = 1.2
      for (let x = -18; x < 18; x += 9) {
        ctx.strokeRect(x, -8, 9, 8)
        ctx.strokeRect(x, 0, 9, 8)
      }
    }
  }
}

const onLight = (row: Site): Site => ({ ...row, tint: lightPictureColour(row.tint) })

export function Marks(
  given: Omit<MarksProps, 'ink'> & {
    satellite: boolean
    cells?: Cell[]
    mode: Mode
    labels: boolean
    playing: boolean
    hidePoints?: boolean
    turbines?: Turbine[]
  },
) {
  const { mode, cells, labels, year, playing, satellite, choose: chosen } = given
  const { light, ink } = useMapInk(satellite)
  // The register keeps each record's own colour. Only what this map draws is darkened for a light one.
  const rows = useMemo(() => (light ? given.rows.map(onLight) : given.rows), [light, given.rows])
  const selected = useMemo(
    () => given.selected && (light ? onLight(given.selected) : given.selected),
    [light, given.selected],
  )
  const records = useMemo(() => new Map(given.rows.map((row) => [row.id, row])), [given.rows])
  const choose = useCallback((row: Site) => chosen(records.get(row.id) ?? row), [chosen, records])
  const props = { ...given, rows, selected, choose, ink }
  const wind = useTurbineSymbols(props.turbines, selected?.id, rows, choose, props.interactive, light)
  const points = useMemo(
    () => (mode === 'future' || mode === 'run-of-river' ? energyMarkers(rows, selected) : rows),
    [mode, rows, selected],
  )
  const effects = useMemo(() => {
    if (wind && mode === 'turbines') return [wind.effect, captions(ink, [], labels, selected, wind.pinHeight)]
    const focus =
      mode === 'mines' || mode === 'geology'
        ? rows.filter((r) => models[r.id])
        : mode === 'harvest' || mode === 'turbines'
          ? []
          : mode === 'future'
            ? points
            : mode === 'stations'
              ? regionalStops(points.filter((row) => !row.structure))
              : points.slice(0, 5)
    const lights = focus.map((r) => lightBeam(r.at, r.tint, mode === 'future' ? 8 + Math.max(0, r.radius - 4) * 7 : 42))
    if (mode === 'future' && playing) {
      // A community may host awards with different target years.
      const lit = new Set(selected ? [selected.at.join(',')] : [])
      for (const row of rows) {
        const place = row.at.join(',')
        if (!row.award || lit.has(place)) continue
        const { first, last } = schedule(row.award)
        if (year >= first && year <= last) {
          lights.push(pulseAt(row.at, row.tint, 17))
          lit.add(place)
        }
      }
    }
    for (const stream of selected?.river?.streams ?? []) {
      for (const line of stream.lines) {
        lights.push(
          glowingLine(line, ink.river[0], 2.8),
          marchingLine(line, { color: ink.river[1], width: 1.6, speed: -18, dash: [7, 12] }),
        )
      }
    }
    if (selected) lights.push(lightBeam(selected.at, selected.tint), pulseAt(selected.at, selected.tint, 31))
    if (selected?.award) lights.push(awardSymbol(selected.award, ink))
    if (mode === 'mines' || mode === 'geology') lights.push(miningSymbols(rows, ink))
    if (mode === 'stations') {
      const dams = rows.filter((row) => row.structure === 'dams')
      if (dams.length) lights.push(damSymbols(dams, ink))
      if (wind) lights.push(wind.effect)
    }
    return [...lights, captions(ink, labels ? focus : [], labels, selected, wind?.pinHeight, mode)]
  }, [mode, rows, points, selected, labels, year, playing, wind, ink])
  return (
    <>
      {cells ? <Columns {...props} cells={cells} /> : !props.hidePoints && <SitePoints {...props} rows={points} />}
      <MapEffects effects={effects} paused={mode === 'future' ? !playing : !!wind || !selected} maxFps={22} />
    </>
  )
}
