import { reviewBearing } from '@/lib/forestry/crownReview'
import { tileStand, returnStyle, type Inspection } from './tileStand'
import { modelEvidence } from './observations'
import { attachSmartForest, type SmartStatus } from '@/lib/forestry/smartForest'
import { type ForestView, surveySource } from '@/lib/forestry/forestScene'
import type { TreeLayer } from '@/lib/forestry/treeLayer'
import { eventFrame } from '@/lib/geo/observationGrid'
import { surfaceHeight, localFrame, followCamera, decodeCamera, standAt } from '@/lib/geo/sceneCamera'
import { imageOf, type Landscape } from './landscape'
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react'
import { Map as MapGL, Marker, MercatorCoordinate, ScaleControl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { sceneLayer, sceneProjection } from '@/lib/geo/sceneLayers'
import { frameFor, surveyLayers, treeReturns } from './layers'
import { cellCenter, sites, type Tile, type View } from './surveys'

function home(tile: Tile, box: HTMLElement, plan = false) {
  const { bearing, scale } = sites[tile.id]
  const span = Math.min(box.clientWidth, box.clientHeight * (plan ? 1.24 : scale))
  return {
    center: tile.site,
    elevation: 0,
    bearing: plan ? 0 : bearing,
    pitch: plan ? 0 : 50,
    roll: 0,
    zoom: Math.log2((60000 * Math.max(80, span)) / (plan ? 316 : 302)),
  }
}

export type TreeDisplay = ForestView & { generated: boolean; dots: boolean; compare: boolean; inspect: Inspection }
function useSmartSurvey(
  map: MapGL | undefined,
  enabled: boolean,
  tile: Tile,
  view: View,
  display: TreeDisplay,
  detail: boolean,
) {
  const [state, setState] = useState<SmartStatus>({ state: 'loading' })
  const renderer = useRef<ReturnType<typeof attachSmartForest> | null>(null)
  const active = enabled && view.surface === 'trees'
  const source = useMemo(
    () =>
      active
        ? surveySource(
            tile.site,
            tile.z,
            {
              ...tile.scans[view.flight],
              trees: tileStand(tile.scans[view.flight], { flight: view.flight, surface: 'trees', crowns: view.crowns })
                .trees,
            },
            display.scenario,
            display.scenario?.sentinel ? modelEvidence(tile.id, { flight: view.flight, surface: 'trees' }) : undefined,
          )
        : null,
    [active, tile, view.flight, view.crowns, display.scenario],
  )
  useLayoutEffect(() => {
    if (!map || !active) return
    const handle = attachSmartForest(map, setState)
    renderer.current = handle
    return () => {
      handle.stop()
      renderer.current = null
    }
  }, [map, active])
  useLayoutEffect(() => {
    if (source)
      renderer.current?.update(source, {
        groundCover: display.groundCover,
        dots: display.dots,
        dotDiameter: detail ? 2.4 : 1.25,
      })
  }, [source, map, display.dots, display.groundCover, detail])
  return active ? state : undefined
}
function useLayers(
  map: MapGL | undefined,
  tile: Tile,
  view: View,
  plan: boolean,
  detail: boolean,
  region: Landscape | undefined,
  cloud: boolean,
  fireDay: number | null,
  { generated, dots, scenario, inspect }: TreeDisplay,
  overview: boolean,
  fail: (message: string) => void,
) {
  const { surface, flight, image, spectral, crowns, harvest } = view
  const extent = dots && inspect !== 'returns' ? 'isolated' : overview ? 'overview' : 'tile'
  useLayoutEffect(() => {
    if (!map) return
    const report = () => {
      const stands = layersDrawn.filter((layer) => 'treeCount' in layer) as TreeLayer[]
      const data = map.getCanvas().dataset
      data.snagCount = String(stands.reduce((n, l) => n + l.snagCount, 0))
      const local = stands.find((s) => s.id === 'survey-stand' || s.id === 'stand')
      data.localTrees = String(local?.treeCount ?? 0)
      data.treeCount = String(stands.reduce((n, l) => n + l.treeCount, 0))
      data.treeLevels = [0, 1, 2].map((i) => stands.reduce((n, l) => n + l.detailCounts[i], 0)).join(',')
      data.treeState = stands.map((l) => l.detailState).join(',') || 'off'
    }
    const layersDrawn: ReturnType<typeof surveyLayers> = []
    try {
      const layers = surveyLayers(
        tile,
        { surface, flight, image, spectral, crowns, harvest },
        plan,
        detail,
        region,
        cloud,
        fireDay,
        generated,
        scenario,
        extent,
      )
      for (const layer of layers) {
        map.addLayer(layer, map.getLayer('measured-returns') ? 'measured-returns' : undefined)
        layersDrawn.push(layer)
        if ('error' in layer && layer.error) throw Error(String(layer.error))
      }
      map.on('idle', report)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not draw the survey')
    }
    return () => {
      map.off('idle', report)
      delete map.getCanvas().dataset.snagCount
      delete map.getCanvas().dataset.localTrees
      delete map.getCanvas().dataset.treeCount
      delete map.getCanvas().dataset.treeLevels
      delete map.getCanvas().dataset.treeState
      for (const { id } of layersDrawn) if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [
    map,
    tile,
    surface,
    flight,
    image,
    spectral,
    crowns,
    harvest,
    extent,
    plan,
    detail,
    region,
    cloud,
    fireDay,
    generated,
    scenario,
    fail,
  ])

  // Separate from the model so showing the recorded points never regenerates a tree.
  useLayoutEffect(() => {
    if (!map || !dots || (surface !== 'trees' && surface !== 'landscape')) return
    const { unit } = frameFor(tile)
    const scan = tile.scans[flight]
    const vertices = treeReturns(scan.points, unit, returnStyle(tile, { surface, flight, crowns, harvest }, inspect))
    const overlay = sceneProjection(
      sceneLayer('measured-returns', tile.site, vertices, detail ? 2.4 : 1.25),
      unit,
      plan,
    )
    try {
      map.addLayer(overlay)
    } catch (e) {
      if (map.getLayer(overlay.id)) map.removeLayer(overlay.id)
      fail(e instanceof Error ? e.message : 'Could not draw LiDAR dots')
      return
    }
    map.getCanvas().dataset.returnCount = String(vertices.length / 6)
    return () => {
      if (map.getLayer(overlay.id)) map.removeLayer(overlay.id)
      delete map.getCanvas().dataset.returnCount
    }
  }, [map, tile, flight, surface, plan, detail, dots, inspect, crowns, harvest, fail])
}

export type Destination = 'site' | 'overview' | 'ground' | 'top' | 'restore' | 'continue' | 'candidate'
export type Visit = {
  location?: [number, number, number]
  destination: Destination
  camera?: string
  site?: Tile['id']
}
export function useSurveyMaps(
  tile: Tile,
  left: View,
  right: View,
  auto: boolean,
  display: TreeDisplay,
  region: Landscape | undefined,
  visit: Visit,
  fireDay: number | null,
  single: boolean,
) {
  const currentTile = useRef(tile)
  useLayoutEffect(() => {
    currentTile.current = tile
  }, [tile])
  const [wide, setWide] = useState(false)
  const [near, setNear] = useState(false)
  const [standing, setStanding] = useState(false)
  const a = useRef<HTMLDivElement>(null),
    b = useRef<HTMLDivElement>(null)
  const [maps, setMaps] = useState<MapGL[]>()
  const [error, fail] = useState('')
  const [plan, setPlan] = useState(false)
  const [detail, setDetail] = useState(false)
  const [selected, setCell] = useState<{ site: string; index: number } | null>(null)
  const cell = selected?.site === tile.id ? selected.index : null
  useEffect(() => {
    const first = a.current!,
      second = b.current!
    let active = true
    let unlink: (() => void) | undefined
    const instances: MapGL[] = []
    const initial = home(currentTile.current, first)
    let previousZoom = initial.zoom
    const observer = new ResizeObserver(() => {
      if (instances.length !== 2) return
      const [primary] = instances
      // Preserve the user's zoom relative to the tile when rotating a phone or resizing the sidebar.
      const base = home(currentTile.current, first).zoom
      const zoom = primary.getZoom() + base - previousZoom
      previousZoom = base
      for (const m of instances) {
        m.setMinZoom(base - 4.8)
        m.resize()
      }
      if (!primary.isMoving()) primary.setZoom(zoom)
    })
    try {
      for (const element of [first, second]) {
        const m = new MapGL({
          container: element,
          style: {
            version: 8,
            sources: {},
            layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#101e24' } }],
          },
          ...initial,
          minZoom: initial.zoom - 4.8,
          maxZoom: 23,
          maxPitch: 89,
          interactive: element === first,
          attributionControl: false,
          renderWorldCopies: false,
          fadeDuration: 0,
        })
        instances.push(m)
        m.on('error', (event) => {
          if (active) fail(event.error.message)
        })
      }
      const [primary, secondary] = instances
      unlink = followCamera(primary, secondary)
      primary.addControl(new ScaleControl({ maxWidth: 85, unit: 'metric' }), 'bottom-right')
      const sync = () => {
        const overhead = primary.getPitch() < 0.01
        setPlan(overhead)
        if (!overhead) setCell(null)
        const zoomIn = primary.getZoom() - home(currentTile.current, first, overhead).zoom
        const [x, y] = frameFor(currentTile.current).offset(primary.getCenter().toArray())
        setWide((old) => zoomIn < (old ? -1 : -1.35))
        setNear((old) => zoomIn > (old ? -0.82 : -0.5) && Math.max(Math.abs(x), Math.abs(y)) < (old ? 135 : 110))
        setStanding(primary.getPitch() > 85)
        setDetail((old) => zoomIn > (old ? 1.15 : 1.45))
      }
      primary.on('move', sync)
      primary.on('click', (e) => {
        if (primary.getPitch() >= 0.01) return
        const { origin, unit } = frameFor(currentTile.current)
        const p = MercatorCoordinate.fromLngLat(e.lngLat)
        const x = Math.floor((p.x - origin.x) / unit + 100),
          y = Math.floor((origin.y - p.y) / unit + 100)
        setCell(x >= 0 && x < 200 && y >= 0 && y < 200 ? { site: currentTile.current.id, index: y * 200 + x } : null)
      })
      observer.observe(first)
      Promise.all(instances.map((m) => m.once('load'))).then(() => {
        if (active) {
          sync()
          setMaps(instances)
        }
      })
    } catch {
      queueMicrotask(() => {
        if (active) fail('This comparison needs a browser with WebGL 2 enabled.')
      })
    }
    return () => {
      active = false
      unlink?.()
      observer.disconnect()
      instances.forEach((m) => m.remove())
    }
  }, [])

  useEffect(() => {
    if (!maps || cell === null) return
    const { origin, unit } = frameFor(tile)
    const { east, north } = cellCenter(cell)
    const centre = new MercatorCoordinate(origin.x + east * unit, origin.y - north * unit, 0).toLngLat()
    // A marker on each map keeps the same cell visible on either side of the divider.
    const pins = maps.map((map) => {
      const element = document.createElement('div')
      element.className = 'pointer-events-none size-4 rounded-full border-2 border-white ring-2 ring-black'
      element.setAttribute('aria-hidden', 'true')
      return new Marker({ element }).setLngLat(centre).addTo(map)
    })
    return () => pins.forEach((pin) => pin.remove())
  }, [cell, maps, tile])

  const primary = maps?.[0]

  const previousVisit = useRef<Visit | undefined>(undefined)
  useLayoutEffect(() => {
    if (!primary || !a.current || previousVisit.current === visit || (visit.site && visit.site !== tile.id)) return
    const { destination } = visit
    if (destination === 'overview' && !region) return
    previousVisit.current = visit
    if (destination === 'continue') {
      primary.setCenterElevation(0)
      primary.setZoom(primary.getZoom())
      return
    }
    const target = home(tile, a.current, destination === 'top')
    const restored = decodeCamera(visit.camera ?? null)
    if (destination === 'candidate' && visit.location) {
      const [x, y, height] = visit.location
      const base = surfaceHeight(tile.scans[left.flight].ground, 201, x + 100, y + 100) / 100
      const ground = base > -327 ? base : 0
      const pitch = 38
      const neighbours = tileStand(tile.scans[left.flight], left).trees
      const trees =
        right.flight === left.flight ? neighbours : neighbours.concat(tileStand(tile.scans[right.flight], right).trees)
      primary.jumpTo({
        ...target,
        bearing: reviewBearing(trees, x, y, ground, height, pitch),
        center: frameFor(tile).point(x, y),
        zoom: Math.min(20.5, target.zoom + 2.7),
        pitch,
        elevation: ground + height * 0.55,
      })
    } else if (destination === 'restore' && restored) {
      primary.jumpTo(restored)
    } else if (destination === 'overview' && region) {
      primary.jumpTo({
        ...target,
        center: region.center,
        pitch: 45,
        bearing: -18,
        zoom: target.zoom - 3.15,
      })
    } else if (destination === 'ground') {
      const k = cell ?? 20100
      const { east, north } = cellCenter(k)
      const point = frameFor(tile).point(east, north)
      const scan = tile.scans[left.flight]
      let z = surfaceHeight(scan.ground, 201, east + 100, north + 100) / 100
      if (region && (left.surface === 'photo' || z <= -327)) {
        const [x, y] = localFrame(region.center).offset(point.toArray())
        z = surfaceHeight(region.epochs[left.flight].ground, 241, (x + 960) / 8, (y + 960) / 8) / 10 - tile.z
      }
      // Start looking downhill. The user can rotate from this view.
      let bearing = primary.getBearing(),
        minimum = Infinity
      for (let b = 0; b < 360; b += 30) {
        const x = east + 100 + 24 * Math.sin((b * Math.PI) / 180),
          y = north + 100 + 24 * Math.cos((b * Math.PI) / 180)
        if (x < 0 || x > 200 || y < 0 || y > 200) continue
        const ground = surfaceHeight(scan.ground, 201, x, y)
        if (ground > -32768 && ground < minimum) {
          minimum = ground
          bearing = b
        }
      }
      if (z > -327) primary.jumpTo(standAt(primary, point.toArray(), z, bearing))
    } else if (destination === 'top') primary.jumpTo(target)
    else primary.easeTo({ ...target, duration: 450 })
  }, [primary, visit, region, tile, cell, left, right])
  const resolved = (view: View): View => {
    if (!region && ['photo', 'landscape', 'rgb', 'infrared', 'shrubs'].includes(view.surface))
      return { ...view, surface: 'points' }
    if (wide && region && view.surface !== 'photo') return { ...view, surface: 'landscape' }
    return auto &&
      (single || left.surface !== 'trees' || right.surface !== 'trees' || left.crowns === right.crowns) &&
      !display.scenario?.preset &&
      !display.scenario?.mortalityPercent &&
      !display.scenario?.sentinel &&
      display.renderer === 'native' &&
      !display.dots &&
      detail &&
      view.surface === 'trees' &&
      !standing
      ? { ...view, surface: 'points' }
      : view
  }
  const l = resolved(left),
    r = resolved(right)
  const cloud = (v: View) =>
    auto &&
    !left.harvest &&
    !right.harvest &&
    !display.dots &&
    near &&
    !standing &&
    fireDay === null &&
    v.surface === 'landscape' &&
    imageOf(v).length === 4
  // The regional inset advances every day. Rebuild the local terrain only when its colours change.
  const frameDay = region && fireDay !== null ? eventFrame(region.localFire, fireDay) : null
  const overview = wide && !display.dots && !left.harvest && !right.harvest
  useLayers(primary, tile, l, plan, detail, region, cloud(l), frameDay, display, overview, fail)
  useLayers(maps?.[1], tile, r, plan, detail, region, cloud(r), frameDay, display, overview, fail)
  const smart = !plan && display.renderer === 'smartimposter'
  const first = useSmartSurvey(primary, smart && (!display.compare || single), tile, l, display, detail)
  const second = useSmartSurvey(maps?.[1], smart && !single, tile, r, display, detail)
  return { a, b, primary, error, plan, cell, wide, standing, left: l, right: r, cloud, first, second }
}
