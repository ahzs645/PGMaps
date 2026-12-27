/**
 * Whether a closed building stands between a place on an open floor and the viewer: a name or a tap would otherwise go
 * through its roof. The buildings are a height every metre, which is fine enough for a name.
 */
type Place = readonly number[]

/** Where the camera is, from a matrix of the floors (`floorMesh`): the one place without a spot on the screen. */
export function eyeOf(m: ArrayLike<number>): [number, number, number] | undefined {
  const rows = [0, 1, 3].map((row) => [m[row], m[4 + row], m[8 + row], -m[12 + row]])
  const det = (a: number, b: number, c: number) =>
    rows[0][a] * (rows[1][b] * rows[2][c] - rows[1][c] * rows[2][b]) -
    rows[0][b] * (rows[1][a] * rows[2][c] - rows[1][c] * rows[2][a]) +
    rows[0][c] * (rows[1][a] * rows[2][b] - rows[1][b] * rows[2][a])
  const all = det(0, 1, 2)
  return all ? [det(3, 1, 2) / all, det(0, 3, 2) / all, det(0, 1, 3) / all] : undefined
}

/** `vertices` has six numbers a corner, with its place first. `metre` is one metre in their unit. */
export function behindBuildings(vertices: Float32Array, metre: number) {
  let [left, low, right, high, top] = [Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < vertices.length; i += 6) {
    left = Math.min(left, vertices[i])
    right = Math.max(right, vertices[i])
    low = Math.min(low, vertices[i + 1])
    high = Math.max(high, vertices[i + 1])
    top = Math.max(top, vertices[i + 2])
  }
  if (!(right > left)) return () => false
  const wide = Math.ceil((right - left) / metre) + 1
  const tall = Math.ceil((high - low) / metre) + 1
  const roofs = new Float32Array(wide * tall).fill(-Infinity)
  const cell = (v: number, from: number) => Math.floor((v - from) / metre)
  for (let i = 0; i < vertices.length; i += 18) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2, 6, 7, 8, 12, 13, 14].map((k) => vertices[i + k])
    const size = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    // A wall has no size from above.
    if (Math.abs(size) < 1e-4 * metre * metre) continue
    const [x1, y1] = [cell(Math.max(ax, bx, cx), left), cell(Math.max(ay, by, cy), low)]
    for (let row = cell(Math.min(ay, by, cy), low); row <= y1; row++)
      for (let col = cell(Math.min(ax, bx, cx), left); col <= x1; col++) {
        const [x, y] = [left + (col + 0.5) * metre - ax, low + (row + 0.5) * metre - ay]
        const b = (x * (cy - ay) - y * (cx - ax)) / size
        const c = ((bx - ax) * y - (by - ay) * x) / size
        if (b < 0 || c < 0 || b + c > 1) continue
        const at = row * wide + col
        roofs[at] = Math.max(roofs[at], az + b * (bz - az) + c * (cz - az))
      }
  }
  return ([x, y, z]: Place, eye: Place) => {
    const [dx, dy, dz] = [eye[0] - x, eye[1] - y, eye[2] - z]
    const long = Math.max(Math.hypot(dx, dy), Math.abs(dz))
    if (!(long > 0) || dz <= 0) return false
    // As far as the highest roof, a metre at a time.
    const steps = Math.min(1, (top - z) / dz) * (long / metre)
    for (let i = 0; i <= steps; i++) {
      const t = (i * metre) / long
      const [col, row] = [cell(x + t * dx, left), cell(y + t * dy, low)]
      if (col < 0 || row < 0 || col >= wide || row >= tall) continue
      if (roofs[row * wide + col] > z + t * dz + 0.5 * metre) return true
    }
    return false
  }
}
