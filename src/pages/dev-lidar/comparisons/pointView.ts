import { MercatorCoordinate } from 'maplibre-gl'
import { treePointVertices } from '../treePointLayer'
import type { TreeCrop } from '../treeIsolation'

/** Normalized canvas coordinates, with depth for resolving overlapping points. */
export function projectComparisonPoint(m: ArrayLike<number>, x: number, y: number, z: number) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (w <= 0) return null
  const depth = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
  const u = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w
  const v = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
  if (Math.abs(depth) > 1 || Math.abs(u) > 1 || Math.abs(v) > 1) return null
  return { x: (1 + u) / 2, y: (1 - v) / 2, depth }
}

/** Frame the visible XYZ cloud, including points that project north of the ground footprint. */
export function fitComparisonPoints(
  crop: TreeCrop,
  canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight'>,
  fieldOfView: number,
) {
  const pitch = 50
  const angle = (pitch * Math.PI) / 180
  const sin = Math.sin(angle),
    cos = Math.cos(angle)
  const { origin, vertices } = treePointVertices(crop)
  const halfWidth = Math.max(1, canvas.clientWidth / 2 - 32)
  const halfHeight = Math.max(1, canvas.clientHeight / 2 - 18)
  const focal = Math.max(1, canvas.clientHeight / 2) / Math.tan((fieldOfView * Math.PI) / 360)
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (let i = 0; i < vertices.length; i += 6) {
    const x = vertices[i]
    const y = vertices[i + 1] - vertices[i + 2] * Math.tan(angle)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const dx = (left + right) / 2,
    dy = (top + bottom) / 2
  const center = new MercatorCoordinate(origin[0] + dx, origin[1] + dy).toLngLat()
  // The nearest point can appear larger than an orthographic bounds fit predicts.
  // Solve the pitched perspective projection for the tightest zoom with padding.
  let unitsPerPixel = 1 / (512 * 2 ** 21)
  for (let i = 0; i < vertices.length; i += 6) {
    const x = vertices[i] - dx,
      y = vertices[i + 1] - dy,
      z = vertices[i + 2]
    const towardsCamera = y * sin + z * cos
    const extent = Math.max(Math.abs(x) / halfWidth, Math.abs(y * cos - z * sin) / halfHeight)
    unitsPerPixel = Math.max(unitsPerPixel, extent + towardsCamera / focal, towardsCamera / (focal * 0.9))
  }
  return { center, zoom: Math.log2(1 / (512 * unitsPerPixel)), pitch, bearing: 0 }
}

/** Map.project() assumes ground level. Pick the displayed sample at its rendered Z instead. */
export function pickComparisonPoint(
  crop: TreeCrop,
  projection: ArrayLike<number>,
  canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight' | 'width'>,
  pointer: { x: number; y: number },
  pointSize: number,
) {
  const { clientWidth: width, clientHeight: height } = canvas
  if (!width || !height || !canvas.width) return null
  // Match the origin translation in coloredVertexLayer before rounding to GPU precision.
  const { origin, vertices } = treePointVertices(crop)
  const m = new Float32Array(projection)
  for (let row = 0; row < 4; row++)
    m[12 + row] = projection[row] * origin[0] + projection[4 + row] * origin[1] + projection[12 + row]
  const radius = (pointSize * width) / canvas.width
  let bestDistance = 8
  let bestDepth = Infinity
  let best = -1
  for (let i = 0; i < vertices.length; i += 6) {
    const point = projectComparisonPoint(m, vertices[i], vertices[i + 1], vertices[i + 2])
    if (!point) continue
    const dx = point.x * width - pointer.x
    const dy = point.y * height - pointer.y
    // Prefer the frontmost painted point when several discs overlap the pointer.
    const distance = Math.max(0, Math.hypot(dx, dy) - radius)
    if (distance < bestDistance || (distance === bestDistance && point.depth <= bestDepth)) {
      bestDistance = distance
      bestDepth = point.depth
      best = i / 6
    }
  }
  return best < 0 ? null : crop.points[best]
}
