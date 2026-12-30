import { frameMatrix } from '@/lib/engines/liveScene'
import { seededRandom } from '@/lib/seededRandom'
import { patchValue } from '@/lib/trees/patches'
import { treeSet } from '@/lib/trees/treeRecord'
import type { DrylandKey } from '@/lib/trees/dryland'
import { indexOf, stops, type Landscape } from './trip'
import { boulevard, center, ground, isPaved, overlook, roadWidth, forecourts, sandiness } from './trail'
import { clamp, mix, stageFrame, station, type Location } from './route'

type Stage = Location['stage']
const brushColumns = 16
export const shrubs = [
  'sage',
  'rabbitbrush',
  'bitterbrush',
  'creosote',
  'brittle',
  'plume',
  'saltbush',
  'mahogany',
] as const
export type Brush = 'local' | (typeof shrubs)[number]
export type Habitat = {
  density: 'sparse' | 'natural' | 'lush'
  brush: Brush
  groundCover: boolean
  trees: boolean
  shrubs: boolean
  /** Low-detail brush from the roadside out to the foot of the hills. */
  horizon: boolean
  debris: boolean
  regeneration: boolean
  canopyEV: number
  groundEV: number
}
export const natural: Habitat = {
  density: 'natural',
  brush: 'local',
  groundCover: true,
  trees: true,
  shrubs: true,
  horizon: true,
  debris: true,
  regeneration: true,
  canopyEV: 0,
  groundEV: 0,
}
export type Instance = { p: [number, number, number]; size: number; yaw: number; rank?: number }
export type Groups = Partial<Record<DrylandKey, Instance[]>>

// Vegetation starts where Ed hits the sand beyond the salt crust.
export const playaEdge = station[indexOf('playa')] + 34

// Wooded slopes behind the tents at 04:19 continue past the loose wheel
// at 04:34. The second clearing at 06:48 is up Buckeye Creek. Fade along
// these approaches in driving metres, including the margins after a stop.
const jump = station[indexOf('jump')]
const wheel = station[indexOf('wheel')]
const mud = station[indexOf('mud')]
export function woodland(land: Landscape, s: number) {
  if (land === 'basin') return clamp((s - jump) / 36)
  if (land === 'canyon') return clamp((wheel + 59 - s) / 46)
  if (land === 'mud') return clamp((s - mud + 32) / 60)
  return 0
}

// Shares of the brush seen on each part of the trip, as running totals.
// Creosote stands above pale, knee-high scrub in the south. Rabbitbrush
// flowers along the first climbs and sage covers the open ridge above.
type Mix = [DrylandKey, number][]
const mixes = {
  desert: [
    ['creosote', 0.4],
    ['saltbush', 0.9],
    ['brittle', 0.95],
    ['rabbitbrush', 1],
  ],
  basin: [
    ['sage', 0.52],
    ['rabbitbrush', 0.79],
    ['saltbush', 0.91],
    ['bitterbrush', 1],
  ],
  climb: [
    ['rabbitbrush', 0.36],
    ['sage', 0.74],
    ['mahogany', 0.87],
    ['bitterbrush', 1],
  ],
  ridge: [
    ['sage', 0.82],
    ['saltbush', 0.92],
    ['bitterbrush', 1],
  ],
  river: [
    ['sage', 0.43],
    ['saltbush', 0.72],
    ['rabbitbrush', 0.92],
    ['bitterbrush', 1],
  ],
  foothill: [
    ['sage', 0.36],
    ['bitterbrush', 0.58],
    ['saltbush', 0.8],
    ['mahogany', 0.92],
    ['plume', 1],
  ],
} satisfies Record<string, Mix>

// The rain at 08:05 turns to snow after the pause at 08:25. Above it the
// slope is open sage, with no trees until the shelter of the snow camp.
export const snowline = 196

function brushMix(land: Landscape, chapter: number, s: number): Mix {
  if (land === 'summit') return s < snowline ? mixes.climb : mixes.ridge
  if (land === 'river') return mixes.river
  if (land === 'pass') return s > 240 ? mixes.foothill : mixes.desert
  if (chapter >= 9) return mixes.desert
  return mixes.basin
}

/** How closely the brush grows, relative to the open basin. */
function brushiness(land: Landscape, s: number) {
  if (land === 'basin') return 1.05 + 0.75 * clamp((s - 170) / 50)
  if (land === 'summit') return s < snowline ? 1.6 : 1.7
  if (land === 'river' || land === 'storm') return 1.55
  if (land === 'canyon') return 1.75
  if (land === 'scrub') return 1.35
  if (land === 'dune') return 1 - 0.72 * sandiness(land, s)
  if (land === 'vegas') return 1.15
  if (land === 'salt') return 0.85
  return 1.08
}

function pickBrush(mix: Mix, u: number) {
  return mix.find(([, share]) => u < share)![0]
}

export function habitat(stage: Stage, options: Habitat, height?: (x: number, s: number) => number) {
  const { land, chapter, size } = stage
  const sets: Groups = {}
  const paved = forecourts(stage)
  const reserves = stops.slice(stage.first, stage.last + 1).map((stop, j) => ({ stop, at: station[j + stage.first] }))
  const camp = reserves.find(({ stop }) => stop.kind === 'camp')?.at
  // The dry lake and the open benches at 24:30, 28:42 and 34:36 have
  // low scrub beyond the clearing. Keep the ridge line above it exposed.
  const open = land === 'salt' || land === 'beatty' || land === 'storm' || land === 'scrub'
  const bench = (s: number) => (open && camp !== undefined ? clamp((106 - Math.abs(s - camp)) / 36) : 0)
  const playa = (s: number) => land === 'salt' && s < playaEdge
  const thicket = (s: number) =>
    Math.max(woodland(land, s), camp === undefined || land === 'salt' ? 0 : clamp((50 - Math.abs(s - camp)) / 30))
  const clear = (s: number, d: number, high: boolean, lowCover = false) => {
    if ((land === 'vegas' && s > boulevard - 28) || paved(s, d) > 0.15) return true
    if (chapter === 0 && s > -9 && s < 18 && (high || (d < 0 && s < 14 && d > -13))) return true
    if (land === 'pass' && Math.abs(s - 147) < 7 && d > 0 && d < 8) return true
    return reserves.some(({ stop, at }) => {
      // Keep the tents, pegs and camera clear. Grass and brush can grow
      // closer behind the tents than boulders or overhanging trees.
      if (stop.kind === 'camp' && s > at - 6 && s < at + (lowCover ? 5 : 8) && d > -13 && d < 7) return true
      if (stop.feature === 'pool' && lowCover) return s > at - 6 && s < at + 9 && d < 0 && d > -13
      return !!stop.feature && Math.abs(s - at - 7) < 13 && Math.abs(d) < 22 && (high || d > 5 || d < -5)
    })
  }
  const surface = height ?? ((x: number, s: number) => ground(land, x, s))
  const put = (id: DrylandKey, s: number, d: number, k: number, yaw: number, sink = 0.029, rank = 0) => {
    const x = center(land, s) + d
    const y = surface(x, s)
    const item: Instance = { p: [x, y - sink * k, -s], size: k, yaw, rank }
    const instances = (sets[id] ??= [])
    instances.push(item)
  }
  const sunny = chapter >= 9 && chapter < 16
  const high = ['summit', 'creek', 'pass'].includes(land)
  const scrub = land === 'canyon' || land === 'mud' || land === 'ghost'
  const density = options.density === 'sparse' ? 0.49 : options.density === 'lush' ? 1.43 : 1
  const edge = roadWidth(land)
  const seed = 1304 + chapter * 319
  const scale = (min: number, max: number, u: number) => mix(min, max, u * u)
  if (land === 'shop') return sets
  const brush = seededRandom(seed)
  // Jittered cells, clustered companions and layered cover, as in
  // Forest Tree Lab's habitat trials. Density never re-rolls a plant.
  const local = (u: number, s: number): DrylandKey => {
    if (options.brush !== 'local') return options.brush
    return pickBrush(brushMix(land, chapter, s), u)
  }
  if (options.shrubs)
    for (let s = -40; s < size + 70; s += 3.2)
      for (const side of [-1, 1])
        for (let col = 0; col < brushColumns; col++) {
          const row = s + brush() * 3.15
          const off = edge + 0.62 + col * 3.4 + brush() * 3
          const band = 3.6 * (patchValue(side * off, -row, seed) - 0.5)
          const cover = thicket(row)
          const chance = (0.47 + band * 0.156 + (col < 3 ? 0.2 : 0) + 0.19 * cover) * brushiness(land, row)
          const rank = brush() / chance
          const take = rank < density
          const yaw = brush() * Math.PI * 2
          const grown = scale(0.6 + 0.24 * cover, high ? 1.24 : 1.2, brush())
          const id = local(brush(), row)
          // Pale scrub stays below the creosote. Wind keeps the ridge low.
          const k = grown * (id === 'saltbush' ? 0.62 : 1) * (land === 'summit' && row > snowline ? 0.6 : 1)
          const neighbor = brush()
          if (!take || playa(row) || clear(row, side * off, k > 0.95, true)) continue
          put(id, row, side * off, k, yaw, 0.022, rank)
          if (neighbor < 0.4 + 0.34 * cover && !playa(row - 1) && !clear(row - 1, side * (off + 0.73), false, true))
            put(id, row - 1, side * (off + 0.73), k * 0.71, yaw + 2, 0.022, rank)
        }
  // Knee-high scrub fills the gaps between the bushes near the road.
  if (options.shrubs) {
    const low = seededRandom(seed + 8)
    for (let s = -30; s < size + 62; s += 1.9)
      for (const side of [-1, 1])
        for (let col = 0; col < 17; col++) {
          const row = s + low() * 1.9
          const d = side * (edge + 0.45 + (col + low()) * 2)
          const rank = low() / (0.8 * (0.45 + patchValue(d, -row, seed + 8, 6)) * brushiness(land, row))
          const k = scale(0.5, 1, low())
          const yaw = low() * Math.PI * 2
          const pick = low()
          if (rank > density || playa(row) || clear(row, d, false, true)) continue
          const dry = pickBrush(brushMix(land, chapter, row), 0) === 'creosote'
          const id = options.brush !== 'local' ? options.brush : pick < (dry ? 0.86 : 0.3) ? 'saltbush' : 'sage'
          put(id, row, d, k, yaw, 0.02, rank)
        }
  }
  if (options.groundCover) {
    const rng = seededRandom(seed + 1)
    for (let i = 0; i < (size + 78) * (sunny ? 3.4 : 11); i++) {
      const s = rng() * (size + 78) - 36
      const d = (rng() < 0.5 ? -1 : 1) * (edge - 0.28 + scale(0, 23, rng()))
      const wet = land === 'river' || land === 'creek' || land === 'storm'
      const k = scale(0.24 + 0.31 * thicket(s), wet ? 1.1 : 0.78, rng()),
        yaw = rng() * 6.28,
        pick = rng()
      const t = 0.53 + 0.23 * Math.sin(s * 0.31 + d * 0.6) + 0.14 * Math.sin(s * 0.14 - d * 0.713)
      const rank = rng() / t
      if (rank > density || playa(s) || clear(s, d, false, true)) continue
      const key =
        sunny && pick < 0.016 && Math.abs(d) > 4
          ? 'agave'
          : sunny && pick < 0.067
            ? 'beavertail'
            : (wet || land === 'crystal') && pick < 0.094
              ? pick < 0.05
                ? 'fiveSpot'
                : 'marigold'
              : pick < 0.42
                ? 'rice'
                : pick < 0.7
                  ? 'feather'
                  : 'grama'
      put(
        key,
        s,
        d,
        k * (key === 'beavertail' ? 1.51 : key === 'agave' ? 0.68 : key === 'feather' ? 0.72 : 1),
        yaw,
        0.014,
        rank,
      )
    }
  }
  // The shelf at 04:19 has a broken band of sage and rabbitbrush
  // immediately beyond the tent flies. Tall grasses line the far bank
  // of the hot spring at 14:48. Keep these local patches off the track.
  if (camp !== undefined && land !== 'salt') {
    const rng = seededRandom(seed + 7)
    const river = land === 'river'
    const woods = woodland(land, camp)
    // Stagger rows of shrubs and grass. Fill the drier sites more
    // sparsely. A change of density only affects the rank threshold.
    const rows = river ? 6 : woods ? 8 : 3
    for (let i = 0; i < rows * 8; i++) {
      const row = camp + (river ? 9.1 : 5.1) + (Math.floor(i / 8) + rng()) * (4 / rows)
      const d = -edge - 1.25 - ((i % 8) + rng() * 0.8) * 1.22
      const rank = rng() / (0.49 + patchValue(d, -row, seed, 4))
      const yaw = rng() * Math.PI * 2
      const size = scale(0.69 + 0.18 * woods, 1.24, rng())
      const pick = rng()
      if (rank > density || clear(row, d, true, true)) continue
      if (!river && (i + Math.floor(i / 8)) % 2 === 0) {
        if (options.shrubs) put(local(pick, row), row, d, size, yaw, 0.022, rank)
      } else if (options.groundCover) {
        put(river || pick < 0.55 ? 'rice' : 'grama', row, d, size * (river ? 2.1 : 1), yaw, 0.014, rank)
      }
    }
  }
  if (options.trees) {
    const rng = seededRandom(seed + 2)
    for (let s = -51; s < size + 78; s += 4.9)
      for (const side of [-1, 1])
        for (let col = 0; col < 7; col++) {
          const row = s + 4.8 * rng()
          const woods = woodland(land, row)
          const d = side * (6.37 + col * 9.8 + rng() * (6.8 - 2.7 * woods))
          const bank = (land === 'river' && row > 207) || (land === 'creek' && row > 133)
          const ridge = high && (land !== 'pass' || row > 292)
          // Pinyon and juniper give out below the open ridge. Ponderosa
          // shelters only the snow camp on the other side of the crest.
          const climb = land === 'summit' ? clamp((224 - row) / 30) : 0
          const shelter = land === 'summit' ? clamp((row - 452) / 45) : 1
          const foothill = scrub || woods > 0
          const mixTree = rng()
          const id: DrylandKey =
            bank && side < 0
              ? 'cottonwood'
              : ridge && mixTree < (land === 'summit' && row > snowline ? 0.34 : land === 'creek' ? 0.06 : 0)
                ? 'pine'
                : ridge || foothill || bank
                  ? mixTree < (land === 'mud' || ridge ? 0.42 : 0.6 + 0.12 * woods)
                    ? 'juniper'
                    : 'pinyon'
                  : mixTree < 0.73
                    ? 'joshua'
                    : 'mesquite'
          const p = ridge
            ? 0.54 * Math.max(climb, shelter)
            : bank
              ? 0.26
              : foothill
                ? mix(scrub ? 0.185 : 0, 0.45 + 0.48 * patchValue(d, -row, seed + 2), woods)
                : sunny && land !== 'dune'
                  ? 0.032 * (1 - bench(row))
                  : land === 'dune'
                    ? 0.018
                    : land === 'vegas' && row < overlook
                      ? 0.045
                      : 0
          const k = scale(0.31 + 0.24 * woods, 0.87, rng()) * (id === 'cottonwood' || id === 'pine' ? 0.67 : 1)
          const yaw = rng() * 6.28
          const rank = rng() / p
          if (!p || rank > density || playa(row) || clear(row, d, true) || (land === 'pass' && row < 300)) continue
          put(id, row, d, k, yaw, 0.08, rank)
          if (options.regeneration && (ridge || bank || foothill) && mixTree > 0.55) {
            const ds = d + Math.sign(d) * 1.9
            if (!clear(row + 2, ds, true)) put(id, row + 2, ds, k * 0.43, yaw + 0.72, 0.05, rank)
          }
        }
    // Two staggered rows of palms face the Beatty forecourt at 23:05.
    const forecourt = land === 'beatty' ? 0 : land === 'salt' ? size : undefined
    if (forecourt !== undefined)
      for (let j = 0; j < 19; j++) {
        const far = j % 2
        put('palm', forecourt - 15 + j * 4.6, -10.4 - far * 4.6, 0.86 + 0.14 * Math.cos(j * 2.1), j * 2.4)
      }
    if (land === 'vegas') {
      put('mesquite', boulevard - 21, 10.8, 0.72, 0.35)
      put('mesquite', boulevard - 16.5, 11.3, 0.61, 2.26)
      for (const side of [-1, 1])
        for (let j = 7; j < 18; j++) {
          if (side > 0 && j >= 7 && j % 3 !== 0) continue
          put('palm', 283 + j * 20, side * (side > 0 && j === 15 ? 9.7 : 7.2), 0.46 + Math.cos(j) * 0.052, j * 2.4)
        }
    }
  }
  if (options.debris && (high || scrub || land === 'river' || land === 'basin')) {
    const wood = seededRandom(seed + 4)
    for (let i = 0; i < (size + 50) * 0.74; i++) {
      const s = wood() * (size + 50) - 23
      const d = (wood() < 0.5 ? -1 : 1) * (edge + 0.59 + scale(0, 13, wood()))
      const type = wood()
      if (clear(s, d, true) || (land === 'pass' && s < 238) || (land === 'basin' && !woodland(land, s))) continue
      const key =
        type < 0.14 && Math.abs(d) > 5
          ? 'log'
          : type < 0.23 && Math.abs(d) > 5
            ? 'stump'
            : high && type < 0.54
              ? 'cones'
              : 'twigs'
      const height = scale(0.56, 1.22, wood())
      put(key, s, d, height, wood() * Math.PI * 2, key === 'log' ? 0.14 : key === 'stump' ? 0.15 : 0.007)
    }
  }
  const grit = seededRandom(seed + 5)
  for (let i = 0; i < (size + 34) * 4.6; i++) {
    const s = grit() * (size + 34) - 15
    const d = (grit() - 0.5) * 11.6
    if (clear(s, d, false) || playa(s) || isPaved(land, s)) continue
    put('pebbles', s, d, scale(0.41, 1.71, grit()), grit() * 6.28, 0.012)
  }
  const rng = seededRandom(seed + 3)
  for (let i = 0; i < (size + 68) * 0.72; i++) {
    const s = rng() * (size + 68) - 31
    const d = (rng() < 0.5 ? -1 : 1) * (edge + 0.23 + scale(0, 21, rng()))
    if (playa(s) || clear(s, d, true)) continue
    const small = Math.abs(d) < 6
    const stone = small ? (chapter % 2 ? 'ironstone' : 'scoria') : i % 5 ? 'granite' : 'sandstone'
    put(
      stone,
      s,
      d,
      scale(0.18, small ? 0.87 : 1.23, rng()) * (1 - 0.64 * bench(s)),
      rng() * 6.28,
      small ? 0.059 : 0.31,
    )
  }
  if (land !== 'dune' && land !== 'salt') {
    const bedrock = seededRandom(seed + 6)
    for (let i = 0; i < (size + 200) * 0.48; i++) {
      const s = bedrock() * (size + 200) - 100
      const side = bedrock() < 0.5 ? -1 : 1,
        d = side * (8 + scale(0, 92, bedrock()))
      if (clear(s, d, true) || (land === 'vegas' && s < 263)) continue
      const u = bedrock(),
        yaw = bedrock() * 6.28
      if (!high && Math.abs(d) > 42 && u < 0.23) {
        // Draw size even for rejected sites, keeping the other rock placements stable.
        const k = scale(0.38, 0.86, bedrock())
        const road = center(land, s),
          x = road + d
        const y = surface(x, s)
        const rise = surface(x + side * 6, s) - surface(x - side * 6, s)
        if (y - surface(road, s) < 1.2 || rise < 1) continue
        // TreeGen's sandstone wall has a weathered +Z face and a flat back.
        // Run the ledge along the contour and face the road downhill.
        const along = surface(x, s + 6) - surface(x, s - 6)
        const angle = side * (clamp(Math.atan2(along, rise), -0.48, 0.48) - Math.PI / 2) + (yaw - Math.PI) * 0.04
        // The 23 m wide face crests at 8.6 m and steps down at the ends.
        // Embed the ends in the bank, skipping sites that would bury the crest.
        const dx = Math.cos(angle) * 11.55 * k,
          ds = Math.sin(angle) * 11.55 * k
        const bed = Math.min(surface(x + dx, s + ds), surface(x - dx, s - ds), y)
        const sink = 6.6 + (y - bed) / k
        if (sink < 7.65) put('cliff', s, d, k, angle, sink)
      } else if (high && u < 0.28) put('scree', s, d, scale(0.46, 1.53, bedrock()), yaw, 0.09)
      else if (Math.abs(d) < 11 && u < 0.63) put('slate', s, d, 1.17, yaw, 0.029)
      else
        put(
          u < 0.5 || land === 'vegas' ? 'limestone' : high || u < 0.86 ? 'granite' : 'sandstone',
          s,
          d,
          scale(0.3, Math.min(Math.abs(d) / 6, high ? 3.4 : 1.7), bedrock()) * (1 - 0.64 * bench(s)),
          yaw,
          0.36,
        )
    }
  }
  return sets
}

// Where the near brush ends, in metres from the centre line.
export const beltStart = 57

/**
 * Brush beyond the roadside columns, out to where the ranges begin. Cells
 * widen with distance and each plant stands for a larger clump, so the
 * slopes stay covered without drawing every bush.
 */
export function distantBrush(stage: Stage, options: Habitat, height: (x: number, s: number) => number) {
  const { land, chapter, size } = stage
  const sets: Partial<Record<(typeof shrubs)[number], Instance[]>> = {}
  if (!options.shrubs || !options.horizon || land === 'shop') return sets
  const rng = seededRandom(9100 + chapter * 319)
  const paved = forecourts(stage)
  const density = options.density === 'sparse' ? 0.49 : options.density === 'lush' ? 1.43 : 1
  const last = land === 'vegas' ? boulevard - 40 : size + 230
  for (const side of [-1, 1])
    for (let off = roadWidth(land) + 1, cell = 4.4; off < 205; off += cell) {
      cell = 4.4 + Math.max(0, off - beltStart) * 0.045
      for (let s = -170; s < last; s += cell) {
        const row = s + rng() * cell
        const d = side * (off + rng() * cell)
        const patch = 0.42 + patchValue(d * 0.4, -row * 0.4, 9100 + chapter)
        const rank = rng() / (0.66 * patch * brushiness(land, row))
        const u = rng()
        const swell = rng()
        const yaw = rng() * Math.PI * 2
        const roadside = Math.abs(d) < beltStart && row > -40 && row < size + 70
        if (roadside || rank > density || (land === 'salt' && row < playaEdge) || paved(row, d) > 0.15) continue
        const id = options.brush === 'local' ? (pickBrush(brushMix(land, chapter, row), u) as Brush) : options.brush
        if (id === 'local') continue
        const x = center(land, clamp(row, -40, size + 40)) + d
        const low = (id === 'saltbush' ? 0.7 : 1) * (land === 'summit' && row > snowline ? 0.65 : 1)
        const k = mix(0.55, 1.15, swell * swell) * low * (1 + (cell - 4.4) * 0.05)
        ;(sets[id] ??= []).push({ p: [x, height(x, row) - 0.04, -row], size: k, yaw, rank })
      }
    }
  return sets
}

// Send the outer belt through the shared record reader. Only illustrative
// models, so no measured attributes. The nearby illustrated landscape and
// non-bank shapes use the same solids on either renderer.
export const farDrawing = { pine: 'ponderosaPine', pinyon: 'pine', juniper: 'fir', cottonwood: 'cottonwood' } as const
export function outerTree(stage: Stage, plant: Instance) {
  const [x, , z] = plant.p
  return Math.abs(x - center(stage.land, -z)) > 35
}

export function distantCover(stage: Stage, sets: Groups, heights: (id: DrylandKey) => number) {
  const rows: Instance[] = []
  const names: (keyof typeof farDrawing)[] = []
  for (const key of Object.keys(farDrawing) as (keyof typeof farDrawing)[]) {
    for (const plant of sets[key] ?? []) {
      if (!outerTree(stage, plant)) continue
      rows.push(plant)
      names.push(key)
    }
  }
  const { lng, lat } = stage.mid
  const m = frameMatrix(stageFrame(stage))
  const records = treeSet(rows.length, { lng, lat }, (i, t) => {
    const {
      p: [x, y, z],
      size,
    } = rows[i]
    t.east = m[0] * x + m[8] * z + m[12]
    t.north = m[1] * x + m[9] * z + m[13]
    t.foot = y
    t.height = heights(names[i]) * size
    t.crownWidth = t.height * (names[i] === 'pine' ? 0.44 : 0.84)
    t.crownFrom = 'rule'
    t.found = 'regional'
    t.growth = 'tree'
  })
  return { records, names }
}
