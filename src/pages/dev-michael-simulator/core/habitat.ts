import { frameMatrix } from '@/lib/engines/liveScene'
import { seededRandom } from '@/lib/seededRandom'
import { patchValue } from '@/lib/trees/patches'
import { treeSet } from '@/lib/trees/treeRecord'
import type { DrylandKey } from '@/lib/trees/dryland'
import { stops } from './trip'
import { boulevard, center, ground, isPaved, roadWidth, forecourts } from './trail'
import { clamp, mix, stageFrame, station, type Location } from './route'

type Stage = Location['stage']
export const shrubs = ['sage', 'rabbitbrush', 'bitterbrush', 'creosote', 'brittle', 'plume'] as const
export type Brush = 'local' | (typeof shrubs)[number]
export type Habitat = {
  density: 'sparse' | 'natural' | 'lush'
  brush: Brush
  groundCover: boolean
  trees: boolean
  shrubs: boolean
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
  debris: true,
  regeneration: true,
  canopyEV: 0,
  groundEV: 0,
}
export type Instance = { p: [number, number, number]; size: number; yaw: number; rank?: number }
export type Groups = Partial<Record<DrylandKey, Instance[]>>

export function habitat(stage: Stage, options: Habitat, height?: (x: number, s: number) => number) {
  const { land, chapter, size } = stage
  const sets: Groups = {}
  const paved = forecourts(stage)
  const reserves = stops.slice(stage.first, stage.last + 1).map((stop, j) => ({ stop, at: station[j + stage.first] }))
  const clear = (s: number, d: number, high: boolean) => {
    if ((land === 'vegas' && s > boulevard - 28) || paved(s, d) > 0.15) return true
    if (chapter === 0 && s > -9 && s < 18 && (high || (d < 0 && s < 14 && d > -13))) return true
    if (land === 'pass' && Math.abs(s - 147) < 7 && d > 0 && d < 8) return true
    return reserves.some(({ stop, at }) => {
      if (stop.kind === 'camp' && Math.abs(s - at - 2) < 8 && d > -13 && d < 7) return true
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
  const playa = (s: number) => land === 'salt' && s < 194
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
    if (land === 'pass' && s > 300) return u < 0.56 ? 'bitterbrush' : u < 0.8 ? 'sage' : 'plume'
    if (sunny || land === 'vegas')
      return u < 0.56 ? 'creosote' : u < 0.76 ? 'brittle' : u < 0.93 ? 'rabbitbrush' : 'plume'
    return u < 0.54 ? 'sage' : u < 0.84 ? 'rabbitbrush' : 'bitterbrush'
  }
  if (options.shrubs)
    for (let s = -40; s < size + 70; s += 3.85)
      for (const side of [-1, 1])
        for (let col = 0; col < 15; col++) {
          const row = s + brush() * 3.79
          const off = edge + 0.62 + col * 3.7 + brush() * 3.2
          const band = 3.6 * (patchValue(side * off, -row, seed) - 0.5)
          const chance =
            (0.45 + band * 0.156 + (col < 3 ? 0.27 : 0)) * (land === 'dune' ? 0.46 : land === 'vegas' ? 0.39 : 1)
          const rank = brush() / chance
          const take = rank < density
          const yaw = brush() * Math.PI * 2
          const k = scale(0.42, high ? 1.18 : 1.12, brush())
          const id = local(brush(), row)
          const neighbor = brush()
          if (!take || playa(row) || clear(row, side * off, k > 0.71)) continue
          put(id, row, side * off, k, yaw, 0.022, rank)
          if (neighbor < 0.29 && !playa(row - 1) && !clear(row - 1, side * (off + 0.73), false))
            put(id, row - 1, side * (off + 0.73), k * 0.71, yaw + 2, 0.022, rank)
        }
  if (options.groundCover) {
    const rng = seededRandom(seed + 1)
    for (let i = 0; i < (size + 78) * 4.2; i++) {
      const s = rng() * (size + 78) - 36
      const d = (rng() < 0.5 ? -1 : 1) * (edge - 0.28 + scale(0, 16, rng()))
      const wet = land === 'river' || land === 'creek' || land === 'storm'
      const k = scale(0.27, wet ? 1.14 : 0.91, rng()),
        yaw = rng() * 6.28,
        pick = rng()
      const t = 0.53 + 0.23 * Math.sin(s * 0.31 + d * 0.6) + 0.14 * Math.sin(s * 0.14 - d * 0.713)
      const rank = rng() / t
      if (rank > density || playa(s) || clear(s, d, false)) continue
      const key =
        sunny && pick < 0.016 && Math.abs(d) > 4
          ? 'agave'
          : sunny && pick < 0.067
            ? 'beavertail'
            : (wet || land === 'crystal') && pick < 0.094
              ? pick < 0.05
                ? 'fiveSpot'
                : 'marigold'
              : pick < 0.63
                ? 'rice'
                : 'grama'
      put(key, s, d, k * (key === 'beavertail' ? 1.51 : key === 'agave' ? 0.68 : 1), yaw, 0.014, rank)
    }
  }
  if (options.trees) {
    const rng = seededRandom(seed + 2)
    for (let s = -51; s < size + 78; s += 4.9)
      for (const side of [-1, 1])
        for (let col = 0; col < 7; col++) {
          const row = s + 4.8 * rng()
          const d = side * (6.37 + col * 9.8 + rng() * 6.8)
          const bank = land === 'river' || (land === 'creek' && row > 133)
          const ridge = high && (land !== 'pass' || row > 292)
          const mixTree = rng()
          const id: DrylandKey =
            bank && side < 0
              ? 'cottonwood'
              : ridge && mixTree < 0.19
                ? 'pine'
                : ridge || scrub || bank
                  ? mixTree < 0.6
                    ? 'juniper'
                    : 'pinyon'
                  : mixTree < 0.73
                    ? 'joshua'
                    : 'mesquite'
          const p = ridge
            ? 0.54
            : bank
              ? 0.26
              : scrub
                ? 0.185
                : sunny && land !== 'dune'
                  ? 0.083
                  : land === 'dune'
                    ? 0.018
                    : 0
          const k = scale(0.31, 0.87, rng()) * (id === 'cottonwood' || id === 'pine' ? 0.67 : 1)
          const yaw = rng() * 6.28
          const rank = rng() / p
          if (!p || rank > density || playa(row) || clear(row, d, true) || (land === 'pass' && row < 300)) continue
          put(id, row, d, k, yaw, 0.08, rank)
          if (options.regeneration && (ridge || bank || scrub) && mixTree > 0.55) {
            const ds = d + Math.sign(d) * 1.9
            if (!clear(row + 2, ds, true)) put(id, row + 2, ds, k * 0.43, yaw + 0.72, 0.05, rank)
          }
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
  if (options.debris && (high || scrub || land === 'river')) {
    const wood = seededRandom(seed + 4)
    for (let i = 0; i < (size + 50) * 0.74; i++) {
      const s = wood() * (size + 50) - 23
      const d = (wood() < 0.5 ? -1 : 1) * (edge + 0.59 + scale(0, 13, wood()))
      const type = wood()
      if (clear(s, d, true) || (land === 'pass' && s < 238)) continue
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
  for (let i = 0; i < (size + 34) * 3.1; i++) {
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
    const stone = small ? (chapter % 2 ? 'ironstone' : 'scoria') : high || chapter < 7 ? 'granite' : 'sandstone'
    put(stone, s, d, scale(0.18, small ? 0.87 : 1.23, rng()), rng() * 6.28, small ? 0.059 : 0.31)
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
          u < 0.5 ? 'limestone' : high ? 'granite' : 'sandstone',
          s,
          d,
          scale(0.3, Math.min(Math.abs(d) / 6, high ? 4.27 : 2.7), bedrock()),
          yaw,
          0.36,
        )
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
