/**
 * The signs and badges drawn on the hill's map. The website draws them as the map opens. Field cannot (it has no
 * canvas), so `scripts/ski-hills/field-map-images.mjs` runs this same file and saves the pictures Field bundles.
 */
import type { BoundarySign } from './skiDestinations'
import { BADGE_PATHS, NO_GO } from './badgePaths'
import { LIFT_COLOR, RATINGS, ratingColor, type Rating } from './skiHill'

/** Picture pixels to a map pixel. */
export const IMAGE_RATIO = 3

/** A small picture, drawn in map pixels at `IMAGE_RATIO`. */
export function drawing(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width * IMAGE_RATIO
  canvas.height = height * IMAGE_RATIO
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is not available')
  ctx.scale(IMAGE_RATIO, IMAGE_RATIO)
  draw(ctx)
  return canvas
}

function drawSign(ctx: CanvasRenderingContext2D, rating: Rating | 'none') {
  ctx.fillStyle = ratingColor(rating === 'none' ? null : rating)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.6
  for (const d of BADGE_PATHS[rating]) {
    const path = new Path2D(d)
    ctx.stroke(path)
    ctx.fill(path)
  }
}

const badge = (rating: Rating | 'none') =>
  drawing(16, 16, (ctx) => {
    ctx.scale(16 / 18, 16 / 18)
    ctx.translate(1, 1)
    drawSign(ctx, rating)
  })

/** The badge of a run reported closed: a red ring and bar, larger than an open run's so it is not missed. */
const noGoBadge = (rating: Rating | 'none') =>
  drawing(22, 22, (ctx) => {
    const { radius, width, bar, scale, color } = NO_GO
    ctx.translate(11, 11)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(0, 0, radius + width / 2 + 0.9, 0, 2 * Math.PI)
    ctx.fill()
    ctx.save()
    ctx.scale(scale, scale)
    ctx.translate(-8, -8)
    drawSign(ctx, rating)
    ctx.restore()
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, 2 * Math.PI)
    ctx.moveTo(-bar, -bar)
    ctx.lineTo(bar, bar)
    ctx.stroke()
  })

/** The plate that hangs along a ski area's rope. */
const boundaryPlate = (sign: BoundarySign) =>
  drawing(66, 42, (ctx) => {
    const plate = (inset: number, radius: number, fill: string) => {
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.roundRect(inset, inset, 66 - 2 * inset, 42 - 2 * inset, radius)
      ctx.fill()
    }
    plate(0, 5, '#fff')
    plate(1.2, 4, '#1b1b1b')
    plate(2.6, 2.8, '#f7941d')
    ctx.fillStyle = '#1b1b1b'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const lines =
      sign === 'not-patrolled'
        ? ([
            ['SKI AREA', 11, 14.5],
            ['BOUNDARY', 11, 25.5],
            ['NOT PATROLLED', 6.6, 35],
          ] as const)
        : ([
            ['SKI AREA', 11.5, 19],
            ['BOUNDARY', 11.5, 32],
          ] as const)
    for (const [words, size, y] of lines) {
      ctx.font = `800 ${size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
      ctx.fillText(words, 33, y, 57)
    }
  })

/** Down the run, white on its line. Drawn pointing along the line, which runs downhill. */
const arrow = () =>
  drawing(12, 12, (ctx) => {
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(4.2, 2.8)
    ctx.lineTo(7.8, 6)
    ctx.lineTo(4.2, 9.2)
    ctx.stroke()
  })

/** A tower's crossbar over the cable: nothing else on the map is drawn that way. */
const liftBar = () =>
  drawing(6, 16, (ctx) => {
    ctx.lineCap = 'round'
    for (const [color, width] of [
      ['#fff', 4.6],
      [LIFT_COLOR, 2.2],
    ] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(3, 3)
      ctx.lineTo(3, 13)
      ctx.stroke()
    }
  })

/** Filled where you get on, open where you get off. */
const station = (boards: boolean) =>
  drawing(14, 14, (ctx) => {
    ctx.fillStyle = boards ? LIFT_COLOR : '#fff'
    ctx.strokeStyle = boards ? '#fff' : LIFT_COLOR
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(2, 2, 10, 10, 2)
    ctx.fill()
    ctx.stroke()
  })

/** Every picture by the name the layers use. */
export const MAP_SIGNS: Readonly<Record<string, () => HTMLCanvasElement>> = {
  ...Object.fromEntries(
    [...RATINGS.map((r) => r.id), 'none' as const].flatMap((rating) => [
      [`ski-${rating}`, () => badge(rating)],
      [`ski-closed-${rating}`, () => noGoBadge(rating)],
    ]),
  ),
  'ski-boundary-plain': () => boundaryPlate('plain'),
  'ski-boundary-not-patrolled': () => boundaryPlate('not-patrolled'),
  'ski-arrow': arrow,
  'ski-lift-bar': liftBar,
  'ski-station-on': () => station(true),
  'ski-station-off': () => station(false),
}
