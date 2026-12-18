type XY = [number, number]

/** Longitude and latitude to the 0–1 square MapLibre draws in. */
export function mercator([lng, lat]: XY): XY {
  return [(lng + 180) / 360, 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)]
}
export function lngLat([x, y]: XY): XY {
  return [x * 360 - 180, (Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI]
}
