/// <reference lib="webworker" />
/** Scenery on the square trail sign. The outline follows the hill on this page, in whichever direction it faces. */
import { contours } from 'd3'
import { seededRandom } from '@/lib/seededRandom'
import { blurred } from './ground'
import { FRAME } from './layout'
import { SIGN_SIDE as SIDE } from './messages'
import type { Page } from './page'
import { conifer, paintGround, sketch, stretchesOf, trace, type Ink, type Scenery } from './paint'

/**
 * Give the runs, lifts and outline a margin of trees. Take the outer rings of a softened mask, so the curves of the
 * snowy rim follow the hill, without holes between runs or sharp corners at turns. This is decoration, never a boundary.
 */
function silhouette(lines: ReturnType<Page['lines']>): Path2D {
  const cell = 6
  const n = SIDE / cell
  const mask = sketch(n, n)
  mask.scale(1 / cell, 1 / cell)
  mask.lineCap = mask.lineJoin = 'round'
  mask.lineWidth = 175
  if (lines.boundary) {
    const [ring] = stretchesOf({ xy: lines.boundary.xy })
    if (ring) {
      trace(mask, ring, true)
      mask.fill()
      mask.stroke()
    }
  }
  for (const line of [...Object.values(lines.runs).flatMap((run) => run.parts), ...Object.values(lines.lifts)]) {
    for (const part of stretchesOf(line)) {
      trace(mask, part)
      mask.stroke()
    }
  }
  const alpha = mask.getImageData(0, 0, n, n).data
  const values = blurred(
    Float32Array.from({ length: n * n }, (_, i) => alpha[i * 4 + 3] / 255),
    n,
    n,
    7,
  )
  const [shape] = contours().size([n, n]).thresholds([0.4])(Array.from(values))
  const path = new Path2D()
  for (const [ring] of shape.coordinates) {
    for (const [i, [x, y]] of ring.entries()) {
      if (!i) path.moveTo(x * cell, y * cell)
      else path.lineTo(x * cell, y * cell)
    }
    path.closePath()
  }
  return path
}

/** Four mitred rails, each with its own grain. */
function timber(ink: Ink) {
  const random = seededRandom(24)
  const grain = ink.createLinearGradient(0, 0, 0, FRAME)
  for (const [at, color] of [
    [0, '#ecc479'],
    [0.06, '#cb8935'],
    [0.25, '#b9792a'],
    [0.6, '#ab6725'],
    [0.87, '#c48837'],
    [0.92, '#9b6024'],
    [1, '#593416'],
  ] as const)
    grain.addColorStop(at, color)
  ink.save()
  ink.strokeStyle = '#462e1f'
  ink.lineWidth = TRIM
  ink.strokeRect(TRIM / 2, TRIM / 2, SIDE - TRIM, SIDE - TRIM)
  for (let i = 0; i < 4; i++) {
    ink.save()
    trace(
      ink,
      [
        [0, 0],
        [SIDE, 0],
        [SIDE - FRAME, FRAME],
        [FRAME, FRAME],
      ],
      true,
    )
    ink.clip()
    ink.fillStyle = grain
    ink.fillRect(0, 0, SIDE, FRAME)
    for (let j = 0; j < 230; j++) {
      const x = random() * SIDE * 1.3 - SIDE * 0.3
      const y = random() * FRAME
      const run = 100 + random() * 980
      ink.beginPath()
      ink.moveTo(x, y)
      ink.bezierCurveTo(x + run * 0.36, y + random() * 9, x + run * 0.6, y - random() * 10, x + run, y)
      ink.strokeStyle = j % 3 ? 'rgba(74,31,6,.07)' : 'rgba(255,232,154,.10)'
      ink.lineWidth = random() * 2 + 0.4
      ink.stroke()
    }
    ink.restore()
    ink.translate(SIDE, 0)
    ink.rotate(Math.PI / 2)
  }
  ink.restore()
}

const TRIM = FRAME + 9

/** A few spruces in the snow in front of the hill, cut off cleanly at the inside of the rails. */
function snowbank(ink: Ink) {
  const random = seededRandom(47)
  const foot = SIDE - TRIM
  const snow = (level: number, color: string) => {
    ink.fillStyle = color
    ink.beginPath()
    ink.moveTo(TRIM, foot)
    for (let x = TRIM; x < SIDE; x += 65) {
      const y = foot - level - random() * 19
      ink.quadraticCurveTo(x + 16, y - random() * 16, x + 65, y)
    }
    ink.lineTo(SIDE, foot)
    ink.closePath()
    ink.fill()
  }
  snow(85, '#ffffff')
  snow(68, '#d9e7f3')
  snow(61, '#fff')
  for (const [x, tallest, count] of [
    [155, 174, 5],
    [587, 140, 7],
    [1190, 116, 4],
    [1600, 188, 7],
    [2530, 177, 5],
  ]) {
    for (let j = 0; j < count; j++) {
      const tall = Math.round(tallest * (0.47 + random() * 0.53))
      const tree = conifer(tall, j, 2 + (j % 3), 0)
      const left = x - tree.width / 2 + (j - (count - 1) / 2) * 37 + random() * 16
      ink.drawImage(tree, left, foot - 65 - random() * 27 - tall)
    }
  }
}

/** The ground painter is shared with the portrait poster. The sign leaves only the mountain and its snowy edge. */
export function paintSign(ink: Ink, page: Page, scenery: Scenery, lines: ReturnType<Page['lines']>, dots: number) {
  const rim = silhouette(lines)
  // Mask the completed painting once. A complex clip around the tree loop makes some renderers
  // apply the entire outline for every tree, stalling even a small hill. This needs no second full canvas.
  paintGround(ink, page, scenery, lines, Math.min(26, page.tree), dots, true)
  ink.save()
  ink.scale(dots, dots)
  ink.globalCompositeOperation = 'destination-in'
  ink.fillStyle = '#ffffff'
  ink.fill(rim)
  ink.globalCompositeOperation = 'destination-over'
  ink.lineJoin = 'round'
  for (const [width, color] of [
    [38, '#d0e0d6'],
    [74, '#e9f0ea'],
    [110, '#f9fcf9'],
    [144, '#a5e4f7'],
  ] as const) {
    ink.lineWidth = width
    ink.strokeStyle = color
    ink.stroke(rim)
  }
  const mid = SIDE / 2
  const sky = ink.createRadialGradient(mid, mid, 0, mid, mid, mid)
  sky.addColorStop(0, '#b8edfc')
  sky.addColorStop(1, '#40c4ed')
  ink.fillStyle = sky
  ink.fillRect(0, 0, SIDE, SIDE)
  ink.globalCompositeOperation = 'source-over'
  timber(ink)
  ink.beginPath()
  ink.rect(TRIM, TRIM, SIDE - 2 * TRIM, SIDE - 2 * TRIM)
  ink.clip()
  snowbank(ink)
  ink.restore()
  return rim
}
