/**
 * Shapes for drawing the sky, as SVG path strings: no DOM and no React, so `react-native-svg` can draw the same
 * ones. Two projections: a strip (bearing across, altitude up, whatever chart gives the scales) and a dome.
 */
import type { SkyPoint } from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import type { Skyline } from './skyState'

/** The scales of a chart with bearings across and altitudes up, in pixels. */
export interface SkyScale {
  x: (bearing: number) => number
  y: (altitude: number) => number
  /** Where the plot starts, right of any axis: no name goes past it. */
  left?: number
  width: number
  height: number
  minAltitude: number
  maxAltitude: number
}

export interface Pixel {
  x: number
  y: number
}

const RAD = Math.PI / 180
const at = ({ x, y }: Pixel) => `${x.toFixed(1)},${y.toFixed(1)}`

/** Pixels to a degree of bearing. A scale that wraps round the compass jumps at one place, so two are read. */
export const pixelsPerBearing = ({ x }: SkyScale): number => Math.min(Math.abs(x(181) - x(180)), Math.abs(x(1) - x(0)))

export const pixelsPerAltitude = ({ y, minAltitude }: SkyScale): number => Math.abs(y(minAltitude + 1) - y(minAltitude))

/**
 * The whole turns to add to a bearing to find every place it is drawn. A chart from 300° to 420° draws 10° at
 * 370; one that wraps bearings itself gives the same pixel whatever is added, and is asked once.
 */
function turns(scale: SkyScale): number[] {
  return Math.abs(scale.x(450) - scale.x(90)) < 1 ? [0] : [-360, 0, 360]
}

/** Every pixel in the chart's width that shows a point of the sky, with `margin` pixels beyond each side. */
export function stripPixels(point: SkyPoint, scale: SkyScale, margin = 0): Pixel[] {
  const y = scale.y(point.altitude)
  return turns(scale)
    .map((turn) => ({ x: scale.x(point.bearing + turn), y }))
    .filter(({ x }) => x >= -margin && x <= scale.width + margin)
}

/** A path across the strip, broken where it leaves the chart or jumps from one end of the compass to the other. */
export function stripPath(points: readonly SkyPoint[], scale: SkyScale): string {
  const halfTurn = pixelsPerBearing(scale) * 180
  const near = ({ x, y }: Pixel) => x > -40 && x < scale.width + 40 && y > -40 && y < scale.height + 40
  let path = ''
  for (const turn of turns(scale)) {
    let previous: Pixel | null = null
    let drawing = false
    // Followed round without the jump at north, so a path that crosses it stays one line.
    let unwound = points.length ? points[0].bearing : 0
    for (const point of points) {
      unwound += ((((point.bearing - unwound + 180) % 360) + 360) % 360) - 180
      const pixel = { x: scale.x(unwound + turn), y: scale.y(point.altitude) }
      if (previous && Math.abs(pixel.x - previous.x) < halfTurn && (near(pixel) || near(previous))) {
        path += drawing ? `L${at(pixel)}` : `M${at(previous)}L${at(pixel)}`
        drawing = true
      } else drawing = false
      previous = pixel
    }
  }
  return path
}

/** The part of a strip above the skyline, to clip what the ground hides. Without a skyline, the whole chart. */
export function stripSky(scale: SkyScale, skyline?: Skyline): string {
  const { width, height } = scale
  if (!skyline) return `M0,0H${width}V${height}H0Z`
  const step = Math.max(0.05, Math.min(0.5, 1 / pixelsPerBearing(scale)))
  const edge: Pixel[] = []
  for (let bearing = 0; bearing < 360; bearing += step)
    edge.push(...stripPixels({ bearing, altitude: skyline(bearing) }, scale, 2))
  if (!edge.length) return `M0,0H${width}V${height}H0Z`
  edge.sort((a, b) => a.x - b.x)
  return `M${edge[0].x.toFixed(1)},-5L${edge.map(at).join('L')}L${edge[edge.length - 1].x.toFixed(1)},-5Z`
}

// ---- Dome ----

export interface DomeScale {
  /** Pixels across the square it is drawn in. */
  size: number
  /** Radius of the level horizon, pixels. */
  radius: number
  /** Radius of the rim, a little below the horizon, so a hilltop's dipping skyline still shows. */
  rim: number
  /**
   * `map`: laid out like the map, east on the right, as if looking down on the sky's bowl. `overhead`: as it
   * looks lying on your back, east on the left, the way star charts are printed.
   */
  view: 'map' | 'overhead'
}

/** Degrees below the level horizon the dome reaches. */
export const DOME_RIM = 3

export function domeScale(size: number, margin: number, view: DomeScale['view'] = 'map'): DomeScale {
  const rim = size / 2 - margin
  return { size, rim, radius: (rim * 90) / (90 + DOME_RIM), view }
}

/** Zenith in the middle, north at the top, altitude in even steps to the rim. */
export function domePixel({ bearing, altitude }: SkyPoint, { size, radius, view }: DomeScale): Pixel {
  const r = (radius * (90 - Math.max(-DOME_RIM, altitude))) / 90
  const across = Math.sin(bearing * RAD) * (view === 'map' ? 1 : -1)
  return { x: size / 2 + r * across, y: size / 2 - r * Math.cos(bearing * RAD) }
}

/**
 * A direction at a point of the sky, clockwise from straight up as you face it, as it runs on the dome: clockwise
 * from the top of the drawing. Up is towards the middle.
 */
export const domeTurn = (bearing: number, tilt: number, view: DomeScale['view']): number =>
  view === 'map' ? 180 + bearing - tilt : 180 - bearing + tilt

/** A path over the dome, broken where it is below the rim. */
export function domePath(points: readonly SkyPoint[], scale: DomeScale): string {
  let path = ''
  let drawing = false
  points.forEach((point, i) => {
    const before = points[i - 1]
    if (before && (before.altitude >= -DOME_RIM || point.altitude >= -DOME_RIM)) {
      if (!drawing) path += `M${at(domePixel(before, scale))}`
      path += `L${at(domePixel(point, scale))}`
      drawing = true
    } else drawing = false
  })
  return path
}

/** The ground as a ring between the skyline and the rim; without a skyline, below the level horizon. Fill it even-odd. */
export function domeGround(scale: DomeScale, skyline?: Skyline): string {
  const ring = (altitude: Skyline) => {
    let path = ''
    for (let bearing = 0; bearing < 360; bearing += 0.5)
      path += `${bearing === 0 ? 'M' : 'L'}${at(domePixel({ bearing, altitude: altitude(bearing) }, scale))}`
    return `${path}Z`
  }
  return ring(() => -DOME_RIM) + ring(skyline ?? (() => 0))
}

// ---- Marks ----

/** A star's radius in pixels: each magnitude is a step of size, faint ones still a dot. */
export const starRadius = (magnitude: number): number => 0.55 + Math.max(0, 5 - magnitude) * 0.4

/** Many dots as one path, so a thousand stars are one element. */
export const dotsPath = (dots: readonly (Pixel & { r: number })[]): string =>
  dots
    .map(({ x, y, r }) => {
      const across = (2 * r).toFixed(2)
      return `M${(x - r).toFixed(1)},${y.toFixed(1)}a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${across},0a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 -${across},0`
    })
    .join('')

/** The lit part of the Moon's disc round 0,0, its bright edge facing right; turn it to face the Sun. */
export function moonLitPath(radius: number, litFraction: number): string {
  const r = radius.toFixed(2)
  // The edge of the shadow is half an ellipse: bulging into the dark side when more than half is lit.
  const inner = (radius * Math.abs(1 - 2 * litFraction)).toFixed(2)
  return `M0,-${r}A${r},${r} 0 0,1 0,${r}A${inner},${r} 0 0,${litFraction > 0.5 ? 1 : 0} 0,-${r}Z`
}

/** A label's box, for keeping labels off each other. */
export interface LabelBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Keeps the labels that fit, first come first served: give them in order of importance. Labels with the same `key`
 * are places to try for one label, and the first that fits is used.
 */
export function labelsThatFit<T extends { key: string; box: LabelBox }>(labels: readonly T[]): T[] {
  const placed: T[] = []
  for (const label of labels) {
    const { key, box } = label
    const clear = placed.every(
      ({ key: other, box: taken }) =>
        other !== key &&
        (box.x + box.width <= taken.x ||
          taken.x + taken.width <= box.x ||
          box.y + box.height <= taken.y ||
          taken.y + taken.height <= box.y),
    )
    if (clear) placed.push(label)
  }
  return placed
}

/** Near enough a label's width at a font size, without measuring it. */
export const labelWidth = (text: string, fontSize: number): number => text.length * fontSize * 0.6
