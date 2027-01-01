import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { type Piece, type Point } from './model'
import { type StreetProfile } from './profile'

export type Projection = 'plan' | 'axonometric' | 'perspective'

/** Paper uses the full section alone. The screen adds a plan window at the same scale. */
export function sectionFrame(profile: StreetProfile, aspect?: number) {
  const { bands, left, right, width, utilities } = profile
  const layout = layoutStreetBands(bands, width)
  const extent = Math.max(width, layout.width)
  const xMin = -left.setback - (left.floors ? 5.2 : 1.5)
  const xMax = extent + right.setback + (right.floors ? 5.2 : 1.5)
  const span = xMax - xMin
  const top = -Math.max(9, Math.max(left.floors, right.floors) * 3 + 1.8)
  const depth = Math.max(1.25, ...utilities.map((u) => u.depth + 0.9))
  const label = Math.max(0.49, span / 65)
  const floor = depth + 4 * label
  const y = floor + 0.7
  const planHeight = aspect === undefined ? 0 : Math.min(profile.length, Math.max(5, span * aspect - (y - top)))
  return { layout, extent, xMin, xMax, span, top, depth, label, floor, y, planHeight, height: y + planHeight - top }
}

export const observers = {
  pedestrian: { label: 'Pedestrian', height: 1.65, kinds: ['walk', 'frontage', 'shared', 'island'] },
  driver: { label: 'Driver', height: 1.2, kinds: ['drive', 'turn', 'bus', 'tram'] },
  cyclist: { label: 'Cyclist', height: 1.55, kinds: ['cycle', 'twoWay', 'shared'] },
}
export type Observer = keyof typeof observers
export const corners = ['Near left', 'Near right', 'Far right', 'Far left']
export const axonometricStyles = {
  trimetric: { label: 'Trimetric', yaw: 35, pitch: 32 },
  isometric: { label: 'Isometric', yaw: 45, pitch: (Math.atan(Math.SQRT1_2) * 180) / Math.PI },
  dimetric: { label: 'Dimetric', yaw: 45, pitch: 18 },
  military: { label: 'Military', yaw: 45, pitch: 90 },
}
export type AxonometricStyle = keyof typeof axonometricStyles

export function eyePosition(profile: StreetProfile, observer: Observer, selected: number) {
  const { kinds, height } = observers[observer]
  const { bands } = profile
  const index =
    bands[selected] && kinds.includes(bands[selected].kind) ? selected : bands.findIndex((b) => kinds.includes(b.kind))
  if (index === -1) return null
  return {
    x: layoutStreetBands(bands).positions[index].center,
    z: bands[index].level + height,
    direction: bands[index].direction,
  }
}

function projection(
  view: Projection,
  corner: number,
  eye: ReturnType<typeof eyePosition>,
  length: number,
  style: AxonometricStyle,
) {
  const { yaw, pitch } = axonometricStyles[style]
  const theta = ([yaw, -yaw, yaw - 180, 180 - yaw][corner] * Math.PI) / 180
  const sin = Math.sin(theta)
  const cos = Math.cos(theta)
  const vertical = style === 'military' ? 0.65 : Math.cos((pitch * Math.PI) / 180)
  const along = Math.sin((pitch * Math.PI) / 180)
  return ([x, y, z]: Point): Point => {
    if (view === 'plan') return [y, x, -z]
    if (view === 'perspective' && eye) {
      const depth = (eye.direction === 1 ? y : length - y) + 2
      return [((x - eye.x) * eye.direction) / depth, (eye.z - z) / depth, depth]
    }
    const behind = x * sin + y * cos
    // Military projection keeps the ground plan to scale and draws heights obliquely.
    return [x * cos - y * sin, -behind * along - z * vertical, behind * vertical - z * along]
  }
}

const layers = { base: -1, ground: 0, paint: 1, left: 2, right: 2, object: 3 }

export function projectStreet(
  pieces: Piece[],
  profile: StreetProfile,
  view: Projection,
  corner: number,
  eye: ReturnType<typeof eyePosition>,
  style: AxonometricStyle = 'trimetric',
) {
  const project = projection(view, corner, eye, profile.length, style)
  const nearSide = corner === 0 || corner === 3 ? 'left' : 'right'
  const ordered = pieces
    .filter((piece) => view !== 'axonometric' || piece.layer !== nearSide)
    .map((piece) => ({ piece, depth: project([piece.x, piece.y, 0])[2] }))
    .sort((a, b) => layers[a.piece.layer] - layers[b.piece.layer] || b.depth - a.depth)
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  const groups = ordered.map(({ piece }) => {
    const polygons = piece.faces.flatMap((face) => {
      const vertices = face.points.map(project)
      const [a, b, c] = vertices
      // Outward normals face the camera for clockwise triangles in SVG space.
      if ((b[0] - a[0]) * (c[1] - a[1]) >= (b[1] - a[1]) * (c[0] - a[0])) return []
      const points = vertices
        .map(([x, y]) => {
          x0 = Math.min(x0, x)
          y0 = Math.min(y0, y)
          x1 = Math.max(x1, x)
          y1 = Math.max(y1, y)
          return `${x.toFixed(5)},${y.toFixed(5)}`
        })
        .join(' ')
      return [{ points, color: face.color }]
    })
    return { polygons, zone: piece.zone, layer: piece.layer }
  })
  const pad = view === 'plan' ? 2.2 : 1
  const viewBox =
    view === 'perspective' ? '-1 -0.56 2 1.1' : [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad].join(' ')
  return { groups, viewBox }
}
