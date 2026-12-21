import type { MapRef, ViewState } from '@maplibre/maplibre-react-native'
import { lngLat, mercator } from '@/pages/dev-indoor-maps/mercator'
import type { XY } from './model'

type View = Pick<ViewState, 'center' | 'zoom' | 'pitch' | 'bearing'>
type Calibration = { anchor: XY; pixelRatio: number; focal?: number }
export type FloorCamera = Calibration & View
export type FloorHandle = { camera(frame: unknown): void; tap(point: unknown): void }

// Expo imperative handles receive arbitrary JSON. Reject invalid coordinates
// and camera values before they get as far as the shader or hit tests.
export const screenPoint = (point: unknown): point is XY =>
  Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
export function floorCamera(frame: unknown): frame is FloorCamera {
  if (!frame || typeof frame !== 'object') return false
  const value = frame as Partial<FloorCamera>
  return (
    screenPoint(value.anchor) &&
    screenPoint(value.center) &&
    [value.zoom, value.bearing, value.pitch, value.pixelRatio].every(Number.isFinite) &&
    value.pixelRatio! > 0 &&
    (value.focal === undefined || (Number.isFinite(value.focal) && value.focal > 0))
  )
}

const radians = Math.PI / 180
const pixelScale = (zoom: number) => 512 * 2 ** zoom

/** MapLibre Native does not expose its matrix. Sample a cross in the map's
 * ground plane to measure the principal point (including camera padding),
 * the scale, and the perspective from the near and far arms. */
export async function calibrateFloor(
  map: Pick<MapRef, 'project'>,
  { center, zoom, pitch, bearing }: View,
): Promise<Calibration> {
  const [x, y] = mercator(center)
  const arm = 112
  const step = arm / pixelScale(zoom)
  const u = step * Math.cos(bearing * radians)
  const v = step * Math.sin(bearing * radians)
  const [anchor, right, down, up] = await Promise.all([
    map.project(center),
    map.project(lngLat([x + u, y + v])),
    map.project(lngLat([x - v, y + u])),
    map.project(lngLat([x + v, y - u])),
  ])
  const span = right[0] - anchor[0]
  const near = down[1] - anchor[1]
  const far = anchor[1] - up[1]
  // Several native calls can straddle a gesture. Never adopt a skewed frame.
  if (
    !(span > 0 && near > 0 && far > 0) ||
    Math.max(Math.abs(right[1] - anchor[1]), Math.abs(down[0] - anchor[0]), Math.abs(up[0] - anchor[0])) > 2 ||
    Math.abs((2 * near * far) / (near + far) - span * Math.cos(pitch * radians)) > 2
  )
    throw Error('Map moved during camera sampling.')
  // At zero pitch both arms are the same length. The map's ordinary
  // vertical field of view is used only until perspective can be measured.
  const focal = pitch > 3 && near > far ? (span * Math.sin(pitch * radians) * (near + far)) / (near - far) : undefined
  return { anchor, pixelRatio: span / arm, focal }
}

/** Column-major Web Mercator to clip transform. Keep the translation in
 * double precision until the shared renderer subtracts the venue's origin.
 * As on the web, the floor shader replaces the clip depth itself. */
export function floorMatrix(camera: FloorCamera, width: number, height: number) {
  const [x, y] = mercator(camera.center)
  const scale = pixelScale(camera.zoom) * camera.pixelRatio
  const focal = camera.focal ?? height * 1.5
  const px = (2 * camera.anchor[0]) / width - 1,
    py = 1 - (2 * camera.anchor[1]) / height
  const c = Math.cos(camera.bearing * radians),
    s = Math.sin(camera.bearing * radians)
  const cos = Math.cos(camera.pitch * radians),
    sin = Math.sin(camera.pitch * radians)
  const matrix = new Float64Array(16)
  const axis = (i: number, across: number, down: number, z: number) => {
    const w = (-scale * (down * sin + z * cos)) / focal
    matrix[i] = (2 * scale * across) / width + px * w
    matrix[i + 1] = (-2 * scale * (down * cos - z * sin)) / height + py * w
    matrix[i + 3] = w
  }
  axis(0, c, -s, 0)
  axis(4, s, c, 0)
  axis(8, 0, 0, 1)
  matrix[12] = px - matrix[0] * x - matrix[4] * y
  matrix[13] = py - matrix[1] * x - matrix[5] * y
  matrix[15] = 1 - matrix[3] * x - matrix[7] * y
  return matrix
}

/** Only camera numbers cross the bridge during a gesture. The first sample
 * and a final check after motion account for any padding or lens change.
 * The map remains the gesture owner throughout. */
export function followFloorCamera(
  map: Pick<MapRef, 'project' | 'getViewState'>,
  subscribe: (listener: (view: ViewState) => void) => () => void,
  send: (camera: FloorCamera | null) => void,
) {
  let disposed = false
  let current: ViewState | undefined
  let calibration: Calibration | undefined
  let sampling = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const present = () => {
    if (!disposed && current && calibration)
      send({
        center: current.center,
        bearing: current.bearing,
        pitch: current.pitch,
        zoom: current.zoom,
        ...calibration,
      })
  }
  const check = async () => {
    if (disposed || sampling) return
    sampling = true
    const before = current
    try {
      const view = await map.getViewState()
      if (disposed || current !== before) return
      current = view
      const next = await calibrateFloor(map, view)
      if (disposed || current !== view) return
      calibration = next
      failures = 0
      present()
    } catch {
      if (disposed) return
      if (++failures >= 3) {
        calibration = undefined
        send(null)
      } else schedule()
    } finally {
      sampling = false
    }
  }
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => void check(), 90)
  }
  const unsubscribe = subscribe((view) => {
    current = view
    present()
    schedule()
  })
  void check()
  return () => {
    disposed = true
    clearTimeout(timer)
    unsubscribe()
  }
}
