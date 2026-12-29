import { blendCamera, routeCamera, terrainPitch, type CameraPose } from '@pgmaps/geo-toolkit/calculations/route-camera'
import type { PowerRoute } from '@pgmaps/geo-toolkit/calculations/power-lines'
import type { MapRef } from '@/components/ui/map'

export type Flight = { kind: 'orbit' | 'spans'; from: number; side: boolean }
export interface Padding {
  left: number
  right: number
  top: number
  bottom: number
}

/** Where the camera stands to look at one support, along the line or square to it. */
export function supportPose(route: PowerRoute, index: number, side: boolean): CameraPose {
  const { point, bearing, height } = route[index]
  // A short pole needs a closer look than a 40 m tower.
  const closer = Math.min(1.1, Math.log2(40 / height))
  return { center: point, bearing: bearing + (side ? 90 : 22), pitch: side ? 66 : 62, zoom: 16.5 + closer }
}

/** A flight once round a support, or on along the spans to the end of the line. Call the result with its seconds. */
export function flightOf(route: PowerRoute, { kind, from, side }: Flight) {
  const start = route[from]
  const last = route.length - 1
  if (kind === 'orbit') {
    const pose = supportPose(route, from, false)
    return (seconds: number) => {
      const share = Math.min(1, seconds / 22)
      return { index: from, finished: share >= 1, pose: { ...pose, bearing: pose.bearing + 360 * share } }
    }
  }
  const closer = Math.min(1.1, Math.log2(40 / start.height))
  const follow = routeCamera(route, 115)
  return (seconds: number) => {
    const distance = start.metres + (start.span ?? 0) * (side ? 0.5 : 0.13) + seconds * (96 / 2 ** closer)
    const { index, center, bearing } = follow(distance)
    const finished = distance >= route[last].metres
    return {
      index: finished ? last : index,
      finished,
      pose: {
        center,
        bearing: bearing + (side ? 90 : 16),
        pitch: side ? 60 : 65,
        zoom: (side ? 15.8 : 16.6) + closer,
      },
    }
  }
}

/** Fits a pose to the room the panels leave, and lifts the camera over ground that would hide the support. */
export function framedPose(map: MapRef, pose: CameraPose, padding: Padding): CameraPose {
  const { clientWidth, clientHeight } = map.getContainer()
  const scale = Math.max(
    0.34,
    Math.min(
      (clientWidth - padding.left - padding.right) / 900,
      (clientHeight - padding.top - padding.bottom) / 560,
      1,
    ),
  )
  const zoom = Math.min(18, pose.zoom + Math.log2(scale))
  let pitch = pose.pitch
  if (map.getTerrain()) {
    const [lng, lat] = pose.center
    const angle = (pose.bearing * Math.PI) / 180
    const run = 120
    const behind = map.queryTerrainElevation([
      lng - (Math.sin(angle) * run) / (111195 * Math.cos((lat * Math.PI) / 180)),
      lat - (Math.cos(angle) * run) / 111195,
    ])
    pitch = Math.max(pitch - 10, terrainPitch(pitch, run, behind, map.queryTerrainElevation(pose.center)))
  }
  return { ...pose, pitch, zoom }
}

export function runFlight(
  map: MapRef,
  route: PowerRoute,
  flight: Flight,
  padding: Padding,
  onSupport: (index: number) => void,
  onEnd: () => void,
) {
  map.stop()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const initial: CameraPose = {
    center: map.getCenter().toArray(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    zoom: map.getZoom(),
  }
  const at = flightOf(route, flight)
  let last = flight.from
  let previous = performance.now()
  let elapsed = 0
  let request = 0
  function tick(now: number) {
    // Pause over background-tab gaps instead of skipping dozens of towers.
    elapsed += Math.min(0.5, Math.max(0, (now - previous) / 1000))
    previous = now
    const { index, pose, finished } = at(elapsed)
    const target = framedPose(map, pose, padding)
    map.jumpTo({ ...(reduced ? target : blendCamera(initial, target, elapsed / 1.35)), roll: 0, padding })
    if (index !== last) {
      last = index
      onSupport(index)
    }
    if (finished) onEnd()
    else request = requestAnimationFrame(tick)
  }
  request = requestAnimationFrame(tick)
  const canvas = map.getCanvasContainer()
  canvas.addEventListener('pointerdown', onEnd)
  canvas.addEventListener('wheel', onEnd, { passive: true })
  return () => {
    cancelAnimationFrame(request)
    canvas.removeEventListener('pointerdown', onEnd)
    canvas.removeEventListener('wheel', onEnd)
  }
}
