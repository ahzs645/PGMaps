/** East, north, elevation and height above ground in centimetres. Keep every selected return at its measured position. */
export function returnVertices(
  points: Int16Array,
  unit: number,
  color: (height: number, east: number, north: number, index: number) => [number, number, number] | null,
) {
  if (points.length % 4 !== 0) throw Error('Incomplete LiDAR return')
  const values = new Float32Array((points.length / 4) * 6)
  let p = 0
  for (let i = 0; i < points.length; i += 4) {
    const c = color(points[i + 3] / 100, points[i] / 100, points[i + 1] / 100, i / 4)
    if (!c) continue
    values[p++] = (points[i] * unit) / 100
    values[p++] = (-points[i + 1] * unit) / 100
    values[p++] = (points[i + 2] * unit) / 100
    for (const channel of c) values[p++] = channel / 255
  }
  return values.subarray(0, p)
}
