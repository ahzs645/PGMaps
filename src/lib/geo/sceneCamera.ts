import { LngLat, MercatorCoordinate, type Map as MapGL } from 'maplibre-gl'
export type Position = [number, number]
export function localFrame(centre: Position) {
  const origin = MercatorCoordinate.fromLngLat(centre)
  const unit = 1 / (40075016.68557849 * Math.cos((centre[1] * Math.PI) / 180))
  const point = (east: number, north: number) =>
    new MercatorCoordinate(origin.x + east * unit, origin.y - north * unit, 0).toLngLat()
  function offset(position: Position) {
    const p = MercatorCoordinate.fromLngLat(position)
    return [(p.x - origin.x) / unit, (origin.y - p.y) / unit] as Position
  }
  return { origin, unit, point, offset }
}

export function cameraState(map: MapGL) {
  return {
    center: map.getCenter().toArray(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    roll: map.getRoll(),
    elevation: map.getCenterElevation(),
  }
}

export function followCamera(source: MapGL, target: MapGL) {
  const sync = () => target.jumpTo({ ...cameraState(source), padding: source.getPadding() })
  source.on('move', sync)
  sync()
  return () => {
    source.off('move', sync)
  }
}

export function encodeCamera(map: MapGL) {
  const { center, zoom, bearing, pitch, elevation } = cameraState(map)
  return [...center, zoom, bearing, pitch, elevation].map((n) => Number(n.toFixed(7))).join(',')
}
export function decodeCamera(raw: string | null) {
  if (!raw || !/^[-0-9.,]+$/.test(raw)) return
  const args = raw.split(',')
  if (args.length !== 6 || args.some((x) => !x || !Number.isFinite(Number(x)))) return
  const [x, y, zoom, bearing, pitch, elevation] = args.map(Number)
  if (
    Math.abs(x) > 180 ||
    Math.abs(y) > 85 ||
    zoom < 0 ||
    zoom > 24 ||
    pitch < 0 ||
    pitch > 90 ||
    Math.abs(bearing) > 360 ||
    Math.abs(elevation) > 10000
  )
    return
  return { center: [x, y] as Position, zoom, bearing, pitch, elevation, roll: 0 }
}

/** Place the eye over the actual local DEM sample, with an explicit target and roll. */
export function standAt(map: MapGL, position: Position, ground: number, bearing: number, eyeHeight = 1.7) {
  const radians = (bearing * Math.PI) / 180
  const ahead = localFrame(position).point(32 * Math.sin(radians), 32 * Math.cos(radians))
  return {
    ...map.calculateCameraOptionsFromTo(LngLat.convert(position), ground + eyeHeight, ahead, ground + eyeHeight - 1),
    roll: 0,
  }
}

/** Interpolate the same two triangles per cell used by terrainVertices. */
export function surfaceHeight(values: ArrayLike<number>, n: number, x: number, y: number) {
  const i = Math.max(0, Math.min(n - 2, Math.floor(x))),
    j = Math.max(0, Math.min(n - 2, Math.floor(y)))
  const u = Math.min(1, Math.max(0, x - i)),
    v = Math.min(1, Math.max(0, y - j)),
    k = j * n + i
  return (
    values[k] * (1 - Math.max(u, v)) +
    values[k + n + 1] * Math.min(u, v) +
    (u > v ? values[k + 1] : values[k + n]) * Math.abs(u - v)
  )
}
