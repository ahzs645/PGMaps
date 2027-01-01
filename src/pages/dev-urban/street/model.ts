import { toWavefrontObj } from '@pgmaps/geo-toolkit/export'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { hexToRgb, rgbToHex } from '@/lib/color'
import { blockEnd, crossing, isTrafficLane, type StreetProfile, zones } from './profile'

// Metres from the left edge, along the street and above road level.
// The same model is projected for the plan and 3D views and written to OBJ.
export type Point = [number, number, number]
export interface Face {
  points: Point[]
  color: string
}
export interface Piece {
  faces: Face[]
  x: number
  y: number
  layer: 'base' | 'ground' | 'paint' | 'object' | 'left' | 'right'
  zone?: number
}

function shade(color: string, factor: number) {
  const [r, g, b] = hexToRgb(color)
  return rgbToHex([r * factor, g * factor, b * factor])
}

function rectangle(x: number, y: number, z: number, w: number, l: number): Point[] {
  return [
    [x - w / 2, y - l / 2, z],
    [x + w / 2, y - l / 2, z],
    [x + w / 2, y + l / 2, z],
    [x - w / 2, y + l / 2, z],
  ]
}

function solid(bottom: Point[], top: Point[], color: string): Face[] {
  const side = shade(color, 0.86)
  const front = shade(color, 0.7)
  const sides = bottom.map((point, i) => {
    const j = (i + 1) % bottom.length
    return { points: [point, bottom[j], top[j], top[i]], color: i % 2 ? side : front }
  })
  return [...sides, { points: top, color }, { points: bottom.slice().reverse(), color: front }]
}

function box(x: number, y: number, z: number, w: number, l: number, h: number, color: string) {
  const bottom = rectangle(x, y, z, w, l)
  return h === 0 ? [{ points: bottom, color }] : solid(bottom, rectangle(x, y, z + h, w, l), color)
}

function foliage(x: number, y: number, z: number, r: number, color: string) {
  const ring = (dz: number, scale: number): Point[] =>
    Array.from({ length: 7 }, (_, i) => {
      const angle = (i * 2 * Math.PI) / 7
      return [x + r * scale * Math.cos(angle), y + r * scale * Math.sin(angle), z + dz * r]
    })
  const middle = ring(0, 1)
  return [...solid(ring(-0.9, 0.5), middle, shade(color, 0.85)), ...solid(middle, ring(0.85, 0.45), color)]
}

const ink = '#304758'
const glass = '#9fcbd2'

function vehicle(x: number, y: number, z: number, width: number, transit: boolean, facing: number) {
  const w = Math.min(width * 0.86, transit ? 2.46 : 1.86)
  const l = transit ? 8.8 : 4.32
  const colors = ['#d87755', '#e5e8ea', '#537e96', '#c8684b', '#49645d']
  const paint = transit ? '#5aabb0' : colors[(Math.floor(y / 6) + (facing > 0 ? 0 : 2)) % colors.length]
  const start = z + 0.17
  return [
    ...[-1, 1].flatMap((side) =>
      [-1, 1].flatMap((d) => box(x + side * w * 0.44, y + d * l * 0.33, z, w * 0.13, 0.58, 0.32, ink)),
    ),
    ...box(x, y, start, w, l, 0.64, paint),
    ...solid(
      rectangle(x, y, start + 0.64, w * 0.96, l * (transit ? 0.97 : 0.74)),
      rectangle(x, y - facing * 0.14, start + (transit ? 2.56 : 1.25), w * 0.86, l * (transit ? 0.94 : 0.5)),
      ink,
    ),
    ...box(x, y - facing * 0.14, start + (transit ? 2.56 : 1.25), w * 0.88, l * (transit ? 0.95 : 0.51), 0.1, paint),
    ...[-1, 1].flatMap((side) => [
      ...box(x + side * w * 0.32, y - facing * (l / 2 + 0.01), z + 0.56, w * 0.22, 0.04, 0.15, '#fb7866'),
      ...box(x + side * w * 0.32, y + facing * (l / 2 + 0.01), z + 0.56, w * 0.22, 0.04, 0.15, '#fff6c9'),
    ]),
  ]
}

function person(x: number, y: number, z: number, cyclist: boolean) {
  return [
    ...[-1, 1].flatMap((d) => [
      ...solid(
        rectangle(x + d * 0.15, y + d * 0.16, z + 0.04, 0.11, 0.14),
        rectangle(x + d * 0.08, y, z + 0.87, 0.14, 0.15),
        ink,
      ),
      ...box(x + d * 0.15, y + d * 0.16, z, 0.12, 0.24, 0.09, ink),
      ...solid(
        rectangle(x + d * 0.28, y - d * 0.11, z + 0.81, 0.1, 0.12),
        rectangle(x + d * 0.17, y, z + 1.36, 0.13, 0.17),
        cyclist ? '#e8834b' : '#c45344',
      ),
    ]),
    ...solid(
      rectangle(x, y, z + 0.8, 0.32, 0.26),
      rectangle(x, y, z + 1.4, 0.37, 0.28),
      cyclist ? '#e8834b' : '#c45344',
    ),
    ...foliage(x, y, z + 1.56, 0.18, '#b67956'),
    ...box(x, y, z + 1.68, 0.31, 0.32, 0.07, ink),
    ...(cyclist
      ? [
          ...box(x, y, z + 0.5, 0.1, 1.22, 0.14, '#c97436'),
          ...[-1, 1].flatMap((d) => box(x, y + d * 0.6, z, 0.1, 0.54, 0.54, ink)),
        ]
      : []),
  ]
}

function frontage(profile: StreetProfile, side: 'left' | 'right', x: number): Piece {
  const facade = profile[side]
  const dir = side === 'left' ? -1 : 1
  const h = facade.floors * 3
  const { length } = profile
  const faces = [
    ...box(x + dir * 2.2, length / 2, 0, 4.4, length, h, side === 'left' ? '#e7ba83' : '#d28468'),
    ...box(x + dir * 2.2, length / 2, h, 4.6, length + 0.17, 0.19, '#d6d8ce'),
  ]
  for (let i = 0; i < facade.floors; i++) {
    for (let y = 1.55; y < length - 0.9; y += 3.1) {
      const windows = box(
        x - dir * 0.04,
        y,
        i * 3 + (i ? 0.69 : 0.09),
        0.09,
        i ? 1.66 : 2.5,
        i ? 1.73 : 2.36,
        facade.use === 'office' ? '#638ba5' : glass,
      )
      faces.push(...windows)
    }
  }
  if (facade.use === 'shops') {
    for (let y = 0.5; y <= length - 0.5; y++)
      faces.push(...box(x - dir * 0.45, y, 2.53, 0.9, 1, 0.24, Math.floor(y) % 2 ? '#c45c48' : '#ffefcc'))
  }
  return { layer: side, x, y: length / 2, faces }
}

export function streetModel(profile: StreetProfile, people: boolean): Piece[] {
  const { bands, length, width } = profile
  const crosswalk = crossing(profile)
  const layout = layoutStreetBands(bands, width)
  const extent = Math.max(width, layout.width)
  const left = -profile.left.setback
  const right = extent + profile.right.setback
  const middle = length / 2
  const pieces: Piece[] = [
    {
      layer: 'base',
      x: (left + right) / 2,
      y: middle,
      faces: box((left + right) / 2, middle, -0.75, right - left, length, 0.2, '#e5dec7'),
    },
  ]
  for (const side of ['left', 'right'] as const) {
    if (profile[side].floors) pieces.push(frontage(profile, side, side === 'left' ? left : right))
  }

  bands.forEach((band, zone) => {
    const { center: x, start } = layout.positions[zone]
    const { level: z, width: w, kind, direction } = band
    const put = (y: number, faces: Face[], layer: Piece['layer'] = 'object') => {
      if (faces.length) pieces.push({ x, y, zone, faces, layer })
    }
    put(middle, box(x, middle, -0.55, w, length, z + 0.55, zones[kind].color), 'ground')
    const paint = (y: number, dx: number, dw: number, dl: number, color = '#faf8ec') =>
      put(y, box(x + dx, y, z + 0.01, Math.min(dw, w), dl, 0, color), 'paint')
    const road = isTrafficLane(kind)
    const spansCrossing = (y: number, radius: number) =>
      crosswalk && y + radius > crosswalk.start && y - radius < crosswalk.end
    if (road) {
      paint(middle, (w - 0.08) / 2, 0.08, length)
      if (kind === 'tram' || kind === 'twoWay') {
        if (kind === 'tram') for (const d of [-1, 1]) paint(middle, d * Math.min(0.72, w * 0.3), 0.11, length, ink)
        else for (let y = 1.5; y < length - 1; y += 3) paint(y, 0, 0.1, 1.6)
      } else if (w > 1.1 && !spansCrossing(direction === 1 ? 2.1 : length - 2.1, 1.32)) {
        const y = direction === 1 ? 2.1 : length - 2.1
        const points: Point[] = [
          [x - 0.49, y, z + 0.02],
          [x + 0.49, y, z + 0.02],
          [x, y + direction * 0.95, z + 0.02],
        ]
        put(y, [{ points: direction === 1 ? points : points.reverse(), color: '#fffdef' }], 'paint')
        paint(y - direction * 0.62, 0, 0.18, 1.31)
      }
    }
    if (crosswalk) {
      if (road || kind === 'parking') {
        for (let dx = 0.15; dx + 0.32 < w; dx += 0.76)
          paint(crosswalk.center, dx - w / 2 + 0.16, 0.32, crosswalk.length)
      } else if (kind !== 'walk' && kind !== 'shared') {
        paint(crosswalk.center, 0, w, crosswalk.length, zones.walk.color)
      }
    }
    if (kind === 'parking') {
      for (let y = 6; y < length; y += 6) if (!spansCrossing(y, 0.04)) paint(y, 0, w, 0.08)
    }
    for (const block of band.blocks) {
      const y = block.start + block.length / 2
      const color =
        block.kind === 'trees' ? zones.trees.color : block.kind === 'loading' ? '#dbab61' : zones.frontage.color
      put(y, box(x, y, z + 0.015, w, block.length, 0.07, color), 'paint')
      if (block.kind === 'loading' && block.length >= 4.5) put(y, vehicle(x, y, z + 0.085, w, false, direction))
      else if (block.kind === 'trees') put(y, tree(x, y, z + 0.085, Math.min(1.55, block.length / 2)))
      else if (block.kind !== 'loading') put(y, bench(x, y, z + 0.085, Math.min(1.6, block.length), w))
    }
    function free(y: number, radius: number) {
      return (
        y - radius >= 0 &&
        y + radius <= length &&
        !band.blocks.some((b) => y + radius > b.start && y - radius < blockEnd(b)) &&
        !spansCrossing(y, radius)
      )
    }
    if (kind === 'trees') {
      for (let y = 3.2; y < length; y += 7) if (free(y, 1.87)) put(y, tree(x, y, z, 1.87))
    } else if (kind === 'rain' || kind === 'median') {
      const r = Math.min(0.63, w * 0.42)
      for (let y = 1.2; y < length; y += 2.25) if (free(y, r)) put(y, foliage(x, y, z + 0.27, r, '#92b868'))
    } else if (kind === 'buffer') {
      for (let y = 1; y < length; y += 2.5) if (free(y, 0.06)) put(y, box(x, y, z, 0.12, 0.12, 0.86, '#fffbee'))
    } else if (kind === 'island' || kind === 'furniture' || kind === 'frontage') {
      for (let y = 3; y < length; y += 8) if (free(y, 0.9)) put(y, bench(x, y, z, 1.75, w))
    } else if (['drive', 'turn', 'parking', 'bus', 'tram'].includes(kind)) {
      const transit = kind === 'bus' || kind === 'tram'
      const parked = kind === 'parking'
      const spacing = parked ? 6 : transit ? 24 : 16
      for (let y = parked ? 3 : transit ? 10 : 6 + (zone % 3) * 2.7; y < length; y += spacing) {
        if (free(y, transit ? 4.5 : 2.2)) put(y, vehicle(x, y, z, w, transit, direction))
      }
    } else if (people && w >= 0.55) {
      for (let y = 3 + (zone % 3) * 2; y < length; y += 9) {
        if (free(y, 1))
          put(y, person(start + w * (zone % 2 ? 0.68 : 0.32), y, z, kind === 'cycle' || kind === 'twoWay'))
      }
    }
  })
  return pieces
}

/** Return horizontal centres of model objects whose footprint meets the section plane. */
export function objectsAtCut(pieces: Piece[], station: number) {
  const result = new Map<number, number>()
  for (const { zone, layer, faces } of pieces) {
    if (layer !== 'object' || zone === undefined) continue
    let min = Infinity,
      max = -Infinity,
      left = Infinity,
      right = -Infinity
    for (const face of faces) {
      for (const [x, y] of face.points) {
        min = Math.min(min, y)
        max = Math.max(max, y)
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
    }
    if (min <= station && station < max) result.set(zone, (left + right) / 2)
  }
  return result
}

function tree(x: number, y: number, z: number, r: number) {
  return [
    ...box(x, y, z, 0.25, 0.25, 4.45, '#80533b'),
    ...foliage(x, y, z + 4.9, r, '#75ac62'),
    ...foliage(x - 0.24, y + 0.22, z + 6.06, r * 0.74, '#99bc6e'),
  ]
}

function bench(x: number, y: number, z: number, l: number, w: number) {
  const width = Math.min(0.58, w * 0.8)
  return [
    ...box(x, y, z + 0.42, width, l, 0.12, '#c58c54'),
    ...box(x - width / 2, y, z + 0.55, 0.1, l, 0.42, '#a56e48'),
    ...[-1, 1].flatMap((d) => box(x, y + d * l * 0.36, z, width * 0.86, 0.1, 0.43, ink)),
  ]
}

/** Coordinates use metres in a local right-handed frame, Z up. */
export function streetObj(pieces: Piece[]) {
  return toWavefrontObj(
    pieces.map(({ layer, faces }, i) => ({ name: `${layer}_${i + 1}`, faces: faces.map(({ points }) => points) })),
    {
      comments: ['Street concept in metres. Local origin on the left, forward is +Y, up is +Z.'],
      precision: 5,
      reuseVertices: false,
    },
  )
}
