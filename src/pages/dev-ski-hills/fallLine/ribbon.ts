import { crossTilt, type Part, type Sample, type Surface } from './analysis'

/** Left and right always refer to looking downhill, even when the viewer turns the model. */
export const LEFT = '#6931a7'
export const RIGHT = '#e8680e'
export const LEVEL = '#fffaf0'
export const INK = '#162d47'
export const SCALE = 25
export const legend = 'linear-gradient(to right, ' + LEFT + ', ' + LEVEL + ', ' + RIGHT + ')'

function ramp(to: string) {
  const rgb = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
  const from = rgb(LEVEL),
    end = rgb(to)
  return Array.from(
    { length: 101 },
    (_, n) => 'rgb(' + from.map((v, i) => Math.round(v + ((end[i] - v) * n) / 100)).join(',') + ')',
  )
}
const purple = ramp(LEFT),
  orange = ramp(RIGHT)
export const tiltColour = (deg: number) =>
  (deg < 0 ? purple : orange)[Math.min(100, Math.round((Math.abs(deg) * 100) / SCALE))]

export const SHAPE_NAMES = { straight: 'Straight', sideways: 'Sideways', trough: 'Trough', ridge: 'Ridge' }

export function pullText(degrees: number) {
  const amount = Math.round(Math.abs(degrees))
  return amount ? amount + '° ' + (degrees < 0 ? 'left' : 'right') : 'Level'
}

export interface Place {
  x: number
  y: number
  z: number
}

export interface RibbonRow {
  sample: Sample
  left: Place
  right: Place
  cuts: { colour: string; y: number; across: number }[]
}

export function makeRibbon(part: Part, surface: Surface): RibbonRow[] {
  return part.samples.map((s) => {
    const point = (d: number) => {
      const x = s.x + s.rx * d,
        z = s.z + s.rz * d
      return { x, z, y: surface.elevation(x, z) }
    }
    // Five observations per side plus the centre. Keep the centre in the middle of the strip
    // even when one edge of the physical run is much farther away.
    const cuts = Array.from({ length: 11 }, (_, i) => {
      const across = ((i - 5) / 5) * (i < 5 ? s.left : s.right)
      return { colour: tiltColour(crossTilt(surface, s, across)), y: point(across).y, across }
    })
    return { sample: s, left: point(-s.left), right: point(s.right), cuts }
  })
}
