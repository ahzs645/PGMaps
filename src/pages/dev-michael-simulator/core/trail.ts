import { seededRandom } from '@/lib/seededRandom'
import { clamp, legs, locate, mix, stages, station } from './route'
import { stops, type Landscape, type Stop, type StopId } from './trip'
import { jobFor, type Item } from './jobs'

export type Obstacle = { x: number; s: number; size: number; kind: 'rock' | 'rut' | 'puddle' | 'log' }
export type Pickup = { x: number; s: number; item: Item; index: number }
const ridges: Partial<Record<Landscape, number>> = {
  canyon: 0.7,
  creek: 0.85,
  pass: 1,
  summit: 1,
  shop: 0,
  basin: 0.52,
  river: 0.55,
  mud: 0.36,
  vegas: 0.15,
  salt: 0.025,
  dune: 0.19,
}
export const roughness = (land: Landscape) => ridges[land] ?? 0.25
// At 37:21 the trail meets the paved highway. The gravel overlook
// above the valley is still separate from the final, urban montage.
export const overlook = station[stops.findIndex((stop) => stop.id === 'overlook')]
export const boulevard = overlook + 55
const bigDune = station[stops.findIndex((stop) => stop.id === 'dune')]
/** Loose sand only drifts round Big Dune. The plains on either side are gravel. */
export const sandiness = (land: Landscape, s: number) =>
  land === 'dune' ? clamp((80 - Math.abs(s - bigDune - 10)) / 40) : 0
export const isPaved = (land: Landscape, s: number) =>
  land === 'shop' || (land === 'vegas' && ((s > 170 && s < 267) || s > overlook + 17))
export const roadWidth = (land: Landscape) =>
  land === 'salt' ? 4.9 : land === 'vegas' ? 3.6 : land === 'summit' ? 2.65 : 3.15

// Both visits to each service yard share the same shoulder. Keep the
// levelling and paving in step with the buildings and the replay camera.
export function serviceApron(stop: Stop): [ahead: number, offset: number] | undefined {
  if (stop.feature === 'trailer') return [stop.id === 'carson' ? 11.53 : 2.24, -13.53]
  if (stop.id === 'minden' || stop.id === 'rejoin') return [16.7, -12]
}

export function forecourts(stage: (typeof stages)[number]) {
  const lots = stops.slice(stage.first, stage.last + 1).flatMap((stop, i) => {
    const service = serviceApron(stop)
    if (!service && (!stop.feature || !['market', 'thrift', 'clown', 'diner', 'motel'].includes(stop.feature)))
      return []
    return [{ s: station[stage.first + i], side: service ? -1 : 1 }]
  })
  return (s: number, offset: number) => {
    if (stage.land === 'shop') return clamp((64 - Math.abs(offset)) / 20)
    if (stage.land === 'vegas')
      return isPaved(stage.land, s) ? clamp((roadWidth(stage.land) + 0.02 - Math.abs(offset)) * 14) : 0
    let amount = 0
    for (const lot of lots) {
      const along = Math.abs(s - lot.s - 3)
      if (along > 27) continue
      amount = Math.max(amount, clamp((27 - along) / 7) * clamp((20 - Math.abs(offset - 8 * lot.side)) / 7))
    }
    return amount
  }
}

// Project each leg's direction into the stage's cross-track axis. Many
// kilometres fit into a few hundred metres of gameplay, so soften the turns
// here before sampling the same centre line for the wheels and the terrain.
// Zero-length stops and truck transfers add no bend.
function guide(stage: (typeof stages)[number]) {
  const { first, last, bearing, size } = stage
  const step = 2
  const count = Math.ceil(size / step) + 1
  const slope = new Float64Array(count)
  let i = first
  for (let j = 0; j < count; j++) {
    const s = Math.min(j * step, size)
    while (i < last && (station[i] < s || !stops[i].approach)) i++
    const approach = stops[i].approach
    if (!approach || legs[i].transfer) continue
    const loc = locate(i, clamp(1 + (s - station[i]) / approach, 0.01, 0.99))
    slope[j] = Math.sin(((loc.heading - bearing) * Math.PI) / 180)
  }
  // Symmetric smoothing avoids turning a sharp map corner into a kink that
  // snaps the chase camera. Ease the first and last metres onto a tangent.
  const offsets = new Float64Array(count)
  let x = 0
  for (let j = 1; j < count; j++) {
    let average = 0
    for (let k = -9; k <= 9; k++) {
      average += (slope[clamp(j + k, 0, count - 1)] * (10 - Math.abs(k))) / 100
    }
    const weight = clamp(j / 9) * clamp((count - 1 - j) / 9)
    x += step * weight * (average * 0.46 - x * 0.018)
    offsets[j] = 8.6 * Math.tanh(x / 8.6)
  }
  return (s: number) => {
    const k = clamp(s / step, 0, count - 1)
    const n = Math.floor(k)
    return mix(offsets[n], offsets[Math.min(count - 1, n + 1)], k - n)
  }
}

const guides = Object.fromEntries(stages.map((stage) => [stage.land, guide(stage)])) as Record<
  Landscape,
  ReturnType<typeof guide>
>

/** A station in the local landscape runs along -Z. Both the tyre contact
 * model and the mesh builder use this cross section, including the ruts. */
export function center(land: Landscape, s: number) {
  if (land === 'shop') return 0
  const bend = land === 'salt' ? 0.33 : land === 'vegas' ? 0.44 : 1
  const wiggle = 1.78 * Math.sin(0.044 * s) + 0.89 * Math.sin(0.079 * s + 0.2) + 1.1 * Math.sin(0.017 * s - 0.6)
  const line = guides[land](s) + wiggle * (0.74 + roughness(land) * 0.54)
  const curve =
    land === 'vegas' && s > overlook && s < boulevard + 12
      ? 4.54 * Math.sin((Math.PI * (s - overlook)) / (boulevard + 12 - overlook)) ** 2
      : 0
  return curve + bend * 10 * Math.tanh(line / 10)
}

export function grade(land: Landscape, s: number) {
  const r = roughness(land)
  if (land === 'vegas' && s > boulevard) return 0
  const hills = r * (2.6 * Math.sin(0.017 * s - 0.25) + 0.59 * Math.sin(0.049 * s + 0.3) + 0.11 * Math.cos(0.12 * s))
  if (land === 'vegas') return hills * clamp((252 - s) / 52) + 6.4 * clamp((s - 261) / 83) * clamp((boulevard - s) / 38)
  if (land === 'summit') return hills + Math.min(s, 400) * 0.112 - Math.max(s - 400, 0) * 0.155
  if (land === 'pass') return hills + 0.13 * clamp(s - 234, 0, 205) - 0.11 * clamp(s - 447, 0, 195)
  if (land === 'creek') return hills - s * 0.056
  if (land === 'basin') return hills - 6 * clamp((s - 74) / 66) + Math.max(s - 156, 0) * 0.042
  return hills
}

// Level aprons keep buildings and tents seated on uneven ground. Fields can
// extend into the shoulder, leaving the driving surface unchanged.
const pads = stops.flatMap((stop, i) => {
  const camp = stop.kind === 'camp'
  const service = serviceApron(stop)
  if (
    !camp &&
    !service &&
    (!stop.feature ||
      !['city', 'diner', 'ghost', 'motel', 'clown', 'workshop', 'market', 'thrift', 'cow', 'spring'].includes(
        stop.feature,
      ))
  )
    return []
  const ahead = service?.[0] ?? (camp ? 0 : stop.id === 'cow' || stop.id === 'water' ? 6 : 12)
  return [
    {
      land: stages[stop.chapter].land,
      s: station[i] + ahead,
      camp,
      left: camp || !!service,
      depth: camp ? 3 : service ? 13 : 10,
      width: camp ? 9 : service ? 27 : 23,
    },
  ]
})

// How high the banks beside the road stand, against a hilly stage. Taken from
// the slope of the USGS ground 200 to 1500 m round each stop. On the open
// plains the film looks straight over the brush to the distant ranges.
const banks: Partial<Record<StopId, number>> = {
  minden: 0.4,
  ludwig: 0.55,
  yerington: 0.35,
  walker: 0.65,
  hawthorne: 0.35,
  basin: 0.45,
  mina: 0.3,
  table: 0.35,
  tonopah: 0.75,
  gem: 0.55,
  goldfield: 0.5,
  goldpoint: 0.4,
  rice: 0.15,
  dune: 0.4,
  market: 0.25,
  fuel: 0.25,
  cow: 0.25,
  bolt: 0.25,
  crystal: 0.15,
  rainbow: 0.2,
  pulley: 0.2,
  epoxy: 0.2,
  spacer: 0.3,
  lee: 0.15,
  pahrump: 0.35,
  rack: 0.4,
  chili: 0.2,
  winch: 0.25,
  pickup: 0.4,
}
const bankRows = Object.fromEntries(
  stages.map(({ land, first, last, size }) => {
    const rows = new Float32Array(Math.ceil(size / 4) + 2)
    for (let j = 0; j < rows.length; j++) {
      const s = Math.min(j * 4, size)
      let i = first
      while (i < last && station[i] < s) i++
      const to = banks[stops[i].id] ?? 1
      const from = i > first ? (banks[stops[i - 1].id] ?? 1) : to
      const start = i > first ? station[i - 1] : 0
      const t = clamp((s - start) / Math.max(1, station[i] - start))
      rows[j] = mix(from, to, t * t * (3 - 2 * t))
    }
    return [land, rows]
  }),
) as Record<Landscape, Float32Array>
export function bankHeight(land: Landscape, s: number) {
  const rows = bankRows[land]
  const k = clamp(s / 4, 0, rows.length - 1)
  const j = Math.floor(k)
  return mix(rows[j], rows[Math.min(rows.length - 1, j + 1)], k - j)
}

export function ground(land: Landscape, x: number, s: number) {
  if (land === 'shop' || (land === 'vegas' && s > boulevard)) return 0
  const lateral = x - center(land, s)
  const a = Math.abs(lateral)
  const side = Math.max(0, a - roadWidth(land))
  const shoulders = clamp(side * 0.32)
  const r = roughness(land)
  const grit =
    0.015 * Math.sin(s * 1.19 + x * 1.1) +
    0.014 * Math.sin(s * 0.6 - x * 2.2) +
    0.01 * Math.cos(2.15 * x) * Math.sin(s * 2.8)
  const ruts = Math.exp(-(((a - 0.7) * 2.75) ** 2)) * (land === 'mud' || land === 'pass' ? 0.12 : 0.035)
  const trench = land === 'pass' ? 0.35 * clamp((12 - Math.abs(s - 141)) / 5) * clamp((2.27 - a) * 1.9) : 0
  const track = isPaved(land, s)
    ? 0
    : (grit * (0.35 + r) - ruts - 0.009 * a * a - trench) * (land === 'vegas' ? clamp((overlook + 4 - s) * 0.5) : 1)
  const cliffs = land === 'summit' && s > 355 && lateral > 0 ? -clamp((s - 355) / 45) * Math.min(20, side * 0.94) : 0
  const far = clamp((a - 12) / 42)
  const near = 1 - far
  const cross =
    1.12 +
    Math.sin(x * 0.042 + s * 0.036) +
    0.58 * Math.sin(x * 0.088 - s * 0.03) +
    near * (0.35 * Math.cos(x * 0.24 + s * 0.13) + 0.15 * Math.cos(x * 0.66 - s * 0.35))
  const rolling = cross * Math.min(7.3, side * 0.139) + near * Math.sin(x * 0.72 - s * 0.34) * 0.13
  const dunes =
    land === 'dune' ? (Math.sin(x * 0.16 + s * 0.04) * Math.min(2.7, side * 0.2) + 3) * sandiness(land, s) : 0
  const slope = land === 'vegas' ? clamp((boulevard - s) / 37) : land === 'salt' ? 0.12 : 1
  // Exposed rock banks give way to a lower horizon at the final ridge.
  const bank =
    land === 'vegas'
      ? clamp((s - 242) / 58) *
        clamp((overlook + 35 - s) / 57) *
        Math.min(1, side * 0.08) *
        Math.min(19, side * 0.63) *
        (1 + 0.27 * Math.sin(0.07 * s + x * 0.14) + 0.22 * Math.sin(0.13 * s - x * 0.36))
      : 0
  const cut =
    land === 'vegas' && lateral > 0
      ? clamp((s - overlook - 10) / 9) *
        clamp((boulevard - s) / 12) *
        Math.min(side * 0.72, 4.7 + 0.26 * Math.cos(x + 0.38 * s)) *
        clamp(side * 1.35)
      : 0
  const height =
    grade(land, s) +
    cut +
    slope * mix(track, rolling * (0.12 + r) * bankHeight(land, s) + dunes * clamp(side / 11) + cliffs + bank, shoulders)
  // A broad level shoulder connects the hot spring to the riverbank.
  if (land === 'river' && lateral < 0)
    return mix(height, grade(land, 220), clamp((s - 211) / 7) * clamp((-lateral - 1) / 2))
  if (a > 1.49)
    for (const pad of pads) {
      if (pad.land !== land || (pad.left ? lateral > 0 : lateral < 0)) continue
      const { depth, width } = pad
      const blend =
        clamp((depth + 5 - Math.abs(s - pad.s)) / 5) *
        clamp((width + 6 - a) / 6) *
        clamp(pad.camp ? (a - 1.49) * 1.01 : side * 0.68)
      if (blend) return mix(height, grade(land, pad.s), blend)
    }
  return height
}

export const course = stages.map(({ first, last, chapter, land }) => {
  const rng = seededRandom(6004 + chapter)
  const obstacles: Obstacle[] = []
  const pickups: Pickup[] = []
  for (let i = first; i <= last; i++) {
    const { approach, id } = stops[i]
    const start = station[i] - approach
    const item = jobFor(i)?.pickup
    if (item && approach > 20) pickups.push({ item, s: start + approach * 0.6, x: (i % 2 ? 1 : -1) * 1.65, index: i })
    if (id === 'descent' || id === 'return' || chapter === 16) continue
    for (let d = 30 + rng() * 11; d < approach - 20; d += 31 + rng() * 20) {
      if (item && Math.abs(d - approach * 0.6) < 15) continue
      const kind =
        land === 'mud' || land === 'creek'
          ? 'puddle'
          : land === 'pass' || land === 'salt' || land === 'dune'
            ? 'rut'
            : land === 'canyon' && rng() < 0.4
              ? 'log'
              : 'rock'
      const size = kind === 'puddle' ? 1.22 : kind === 'rock' ? 0.39 + rng() * 0.23 : 0.75
      obstacles.push({ s: start + d, x: (0.8 + rng() * 0.9) * (rng() < 0.5 ? -1 : 1), size, kind })
    }
  }
  return { obstacles, pickups }
})
