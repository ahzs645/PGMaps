import { blendCamera, routeCamera, terrainPitch, type CameraPose } from '@pgmaps/geo-toolkit/calculations/route-camera'
import type { MapRef } from '@/components/ui/map'
import { princeGeorgeLine } from './transmission'

export const { path } = princeGeorgeLine
export const follow = routeCamera(path, 115)
const end = path[path.length - 1].metres
export type Flight = { kind: 'orbit' | 'spans'; from: number; across: boolean }

export function flightAt(flight: Flight, seconds: number) {
  const start = path[flight.from]
  if (flight.kind === 'orbit') {
    const t = Math.min(1, seconds / 22)
    return {
      index: flight.from,
      finished: t >= 1,
      pose: {
        center: start.point,
        bearing: start.bearing + 22 + 360 * t,
        pitch: 62,
        zoom: 17.35,
      },
    }
  }
  const distance = start.metres + (start.span ?? 0) * (flight.across ? 0.5 : 0.13) + seconds * 96
  const { index, center, bearing } = follow(distance)
  return {
    index: distance >= end ? path.length - 1 : index,
    finished: distance >= end,
    pose: {
      center,
      bearing: bearing + (flight.across ? 90 : 16),
      pitch: flight.across ? 56 : 65,
      zoom: flight.across ? 15.8 : 16.9,
    },
  }
}

export function framedPose(map: MapRef, pose: CameraPose, sidebar = 0) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const scale = Math.max(0.34, Math.min((w - sidebar) / 960, h / 740))
  const zoom = Math.min(18, pose.zoom + Math.log2(scale))
  let pitch = pose.pitch
  if (pose.zoom > 15 && pose.pitch > 0 && map.getTerrain()) {
    const [lon, lat] = pose.center
    const rad = (pose.bearing * Math.PI) / 180
    const run = 120
    const behind = map.queryTerrainElevation([
      lon - (Math.sin(rad) * run) / (111195 * Math.cos((lat * Math.PI) / 180)),
      lat - (Math.cos(rad) * run) / 111195,
    ])
    const target = map.queryTerrainElevation(pose.center)
    pitch = Math.max(pitch - 10, terrainPitch(pitch, run, behind, target))
  }
  return { ...pose, pitch, zoom, roll: 0 }
}

export function runFlight(
  map: MapRef,
  flight: Flight,
  sidebar: number,
  compact: boolean,
  reduce: boolean,
  select: (i: number) => void,
  stop: () => void,
) {
  map.stop()
  const initial: CameraPose = {
    center: map.getCenter().toArray(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    zoom: map.getZoom(),
  }
  let last = flight.from
  let previous = performance.now()
  let elapsed = 0
  let request = 0
  function tick(now: number) {
    // Pause over background-tab gaps instead of skipping dozens of towers.
    elapsed += Math.min(0.5, Math.max(0, (now - previous) / 1000))
    previous = now
    const { index, pose, finished } = flightAt(flight, elapsed)
    const target = framedPose(map, pose, sidebar)
    const camera = reduce ? target : blendCamera(initial, target, elapsed / 1.35)
    const h = map.getContainer().clientHeight
    map.jumpTo({
      ...camera,
      roll: 0,
      padding: { top: Math.round(h * 0.25), right: sidebar, bottom: Math.min(124, h * 0.25), left: compact ? 14 : 36 },
    })
    if (index !== last) {
      select(index)
      last = index
    }
    if (finished) stop()
    else request = requestAnimationFrame(tick)
  }
  request = requestAnimationFrame(tick)
  const canvas = map.getCanvas()
  canvas.addEventListener('pointerdown', stop)
  canvas.addEventListener('wheel', stop, { passive: true })
  return () => {
    cancelAnimationFrame(request)
    canvas.removeEventListener('pointerdown', stop)
    canvas.removeEventListener('wheel', stop)
  }
}
