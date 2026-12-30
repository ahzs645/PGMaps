/**
 * Layers between holes: the loose ground down to rock, and beds that several logs name in the same order. A picture of
 * what the logs suggest, checked by hiding holes. Free of DOM access. The rules are in docs/drillhole-explorer.md
 * ("Layers between holes"); the interpolation is `spread.ts`.
 */
import { pointInRing } from '@/lib/geo/pointInRing'
import { hullRing } from '@/lib/lidar/lidarBcArea'
import { median } from '@/lib/median'
import { barriersAt, type Fault } from './faults'
import { across, pointAt, type PlacedHole, type Point, type Slice } from './geometry'
import { TOUCHING_M } from './intervals'
import type { Interval } from './sites'
import { barrierIndex, valueAt, type IsCut, type Reading } from './spread'

const COVER = 0
/** Rows whose words fit no kind of rock. */
const UNSORTED = 1
/** Faults and veins cut across beds, so they are no layer themselves. */
const CUTTING: readonly number[] = [6, 7]
/** Dykes cut across too, and the rest say nothing of which bed it is. */
const NO_BED =
  /\b(dyke|dike|bedrock|unknown|unresolved|lost|missing|no (sample|recovery|core|return)|not logged|end of hole|overburden|casing|ovbd?|cas|ob|drift|collar)\b/
/** A name seen in fewer holes than this is left out. */
const LEAST_HOLES = 3
/** Of the holes that name a bed, the share where it must come once only: a name that repeats is a rock type. */
const ONCE = 0.8
/** How far past the outermost holes layers run, as a share of their reach. */
const PAST_HOLES = 0.1
/** Nor one in fewer than this share of the logged holes: a rare rock type can well come once in each. */
const COMMON = 0.1
/** Two beds found the other way up in more than this share of the holes that have both are not both layers. */
const UPSET = 0.2
export const MOST_LAYERS = 12
/** Holes started this close together are hidden together, or one would give the other away. */
const SAME_PAD_M = 10
/** Fewer holes than this is too few to check by. */
const LEAST_TESTED = 5
const MOST_NODES = 90
const SMALLEST_STEP_M = 1
/** Distances offered for filling out from holes, in metres. */
export const LAYER_REACHES = [50, 100, 250, 500, 1000, 2500] as const

interface Bed {
  key: string
  /** Part of the loose ground: its depth below the surface carries between holes, not its level. */
  loose: boolean
  name: string
  top: Point
  base: Point
  /** Its top is where the loose ground starts, so more of it may have been worn away. */
  worn: boolean
  /** The log ends in it. */
  open: boolean
}

export interface LayerHole {
  id: string
  /** Read off this cross section, not drilled. */
  section?: string
  /** Says only where beds start: one it does not list may still be there. */
  topsOnly?: boolean
  top: Point
  /** Where the log ends. */
  end: Point
  /** Where rock starts, if the log says. */
  rock: Point | null
  /** The log ends before rock. */
  shortOfRock: boolean
  underground: boolean
  beds: Bed[]
}

const keyOf = (unit: string) =>
  unit
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '')

/**
 * How deep loose ground goes in a log in depth order, and whether rock is known to start there. Rock cannot start above
 * loose ground, so a gap in the log, or a row nobody could sort, with more loose ground right below it is passed over.
 */
function looseGround(log: readonly Interval[]) {
  let covered = 0
  for (const { to, group } of log) {
    if (group === COVER) covered = Math.max(covered, to)
    else if (group !== UNSORTED) break
  }
  // A log that starts below the surface says nothing of where rock starts; one that ends its loose ground does.
  return {
    covered,
    known: log.some(
      ({ from, group }) => group !== COVER && (covered > 0 ? from >= covered - TOUCHING_M : from <= TOUCHING_M),
    ),
  }
}

/** The depth where rock starts under loose ground, or null where the log does not show it. */
export function rockDepth(log: readonly Interval[]): number | null {
  const { covered, known } = looseGround([...log].sort((a, b) => a.from - b.from || a.to - b.to))
  return known && covered > 0 ? covered : null
}

export function layerHoles(placed: readonly PlacedHole[]): LayerHole[] {
  return placed.flatMap((hole) => {
    const log = [...hole.log].sort((a, b) => a.from - b.from || a.to - b.to)
    if (!log.length) return []
    const at = (depth: number) => pointAt(hole, depth)
    const { underground } = hole.site
    const { covered, known } = looseGround(log)
    const end = Math.max(...log.map(({ to }) => to))
    const beds: Bed[] = []
    for (const { from, to, group, unit } of log) {
      const loose = group === COVER
      const word = keyOf(unit)
      if (CUTTING.includes(group) || !word || NO_BED.test(word)) continue
      const key = loose ? `loose ${word}` : word
      const last = beds.at(-1)
      if (last?.key === key) {
        last.base = at(to)
        last.open = to >= end - TOUCHING_M
      } else
        beds.push({
          key,
          loose,
          name: unit.trim(),
          top: at(from),
          base: at(to),
          worn: !loose && !underground && Math.abs(from - covered) <= TOUCHING_M,
          open: to >= end - TOUCHING_M,
        })
    }
    return [
      {
        id: hole.site.id,
        top: hole.top,
        end: at(end),
        rock: !underground && known ? at(covered) : null,
        shortOfRock: !underground && !known && covered >= end - TOUCHING_M,
        underground,
        beds,
      },
    ]
  })
}

interface Bedding {
  key: string
  name: string
  loose: boolean
  /** Enough logs name it once each for it to be a bed in them too. */
  named: boolean
}
/** Names that are one bed each, from the top down. Empty where logs name rock types, which come again and again. */
export function bedOrder(holes: readonly LayerHole[]): Bedding[] {
  const seen = new Map<string, { name: string; loose: boolean; once: number; holes: number }>()
  const drawn = new Set(holes.flatMap(({ section, beds }) => (section ? beds.map(({ key }) => key) : [])))
  const drilled = holes.filter(({ section }) => !section).length
  const isBed = (once: number, count: number) => once >= Math.max(LEAST_HOLES, drilled * COMMON, count * ONCE)
  for (const { beds, section } of holes) {
    const counts = new Map<string, number>()
    for (const { key, name, loose } of beds) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
      if (!seen.has(key)) seen.set(key, { name, loose, once: 0, holes: 0 })
    }
    if (section) continue
    for (const [key, times] of counts) {
      const entry = seen.get(key)!
      entry.holes++
      if (times === 1) entry.once++
    }
  }
  let kept = [...seen]
    .filter(([key, { once, holes: count }]) => drawn.has(key) || isBed(once, count))
    // A geologist drew those in sections as beds, whatever the logs' words come to.
    .sort(
      (a, b) => Number(drawn.has(b[0])) - Number(drawn.has(a[0])) || b[1].once - a[1].once || (a[0] < b[0] ? -1 : 1),
    )
    .map(([key]) => key)
  // How many holes have one bed over another.
  const over = new Map<string, number>()
  const pair = (a: string, b: string) => over.get(`${a}\n${b}`) ?? 0
  for (const { beds } of holes) {
    const names = beds.map(({ key }) => key).filter((key, _, all) => all.indexOf(key) === all.lastIndexOf(key))
    names.forEach((above, index) =>
      names.slice(index + 1).forEach((below) => over.set(`${above}\n${below}`, pair(above, below) + 1)),
    )
  }
  // The most widespread first: a bed that sits the wrong way up with one already kept is dropped.
  kept = kept.reduce<string[]>((so, key) => {
    const fits = so.every((other) => {
      const [up, down] = [pair(key, other), pair(other, key)]
      return Math.min(up, down) <= (up + down) * UPSET
    })
    return fits && so.length < MOST_LAYERS ? [...so, key] : so
  }, [])
  const levels = new Map(kept.map((key) => [key, meanLevel(holes, key)]))
  const order: string[] = []
  while (order.length < kept.length) {
    const left = kept.filter((key) => !order.includes(key))
    const above = (key: string) => left.filter((other) => pair(other, key) > pair(key, other)).length
    order.push(left.sort((a, b) => above(a) - above(b) || levels.get(b)! - levels.get(a)!)[0])
  }
  return order.map((key) => {
    const { name, loose, once, holes: count } = seen.get(key)!
    return { key, name, loose, named: isBed(once, count) }
  })
}

function meanLevel(holes: readonly LayerHole[], key: string) {
  const tops = holes.flatMap(({ beds }) => beds.filter((bed) => bed.key === key).map(({ top }) => top[1]))
  return tops.reduce((sum, up) => sum + up, 0) / tops.length
}

/** A hole's word on one surface. A limit counts only where the other holes would put the surface past it. */
interface Said extends Reading {
  /** The cross section it was read off, hidden whole when checking. */
  section?: string
  start: Point
  limit?: 'least' | 'most'
}

/** Limits become readings where they are broken, the way a hole that stopped short still says "deeper than this". */
function withLimits(said: readonly Said[], reach: number, isCut: IsCut | null): Reading[] {
  const known = said.filter(({ limit }) => !limit)
  const broken = said.filter(({ x, y, value, limit }) => {
    if (!limit) return false
    const guess = valueAt(known, x, y, { reach, isCut })
    return limit === 'least' ? guess < value : guess > value
  })
  return broken.length ? [...known, ...broken] : known
}

export interface LayerCheck {
  /** Holes that log it. */
  holes: number
  /** Cross sections that draw it. */
  sections: number
  /** Of both, the ones the rest could speak for while hidden. */
  tested: number
  /** The middle miss, in metres; NaN with none tested. */
  miss: number
  /** The middle miss of giving every hole the same average instead. */
  flatMiss: number
}
/** Nothing to tell apart: a bed at the surface in every hole is found by either way. */
const SAME_M = 0.05
/** Enough holes, and nearer than one average for all of them. */
export const isLayerBorneOut = ({ tested, miss, flatMiss }: Pick<LayerCheck, 'tested' | 'miss' | 'flatMiss'>) =>
  tested >= LEAST_TESTED && (miss < flatMiss || miss < SAME_M)

const middleOf = (values: readonly number[]) => median(values) ?? NaN

function checkOf(said: readonly Said[], reach: number, isCut: IsCut | null): LayerCheck {
  const known = said.filter(({ limit }) => !limit)
  const [misses, flat]: Map<string, number[]>[] = [new Map(), new Map()]
  known.forEach(({ x, y, value, start, section }, index) => {
    const far = (each: Said) =>
      (!section || each.section !== section) &&
      Math.hypot(each.start[0] - start[0], each.start[2] - start[2]) >= SAME_PAD_M
    // Those out of reach of this hole's own neighbours cannot change the answer.
    const others = said.filter((each) => far(each) && Math.hypot(each.x - x, each.y - y) <= reach * 2)
    const guess = valueAt(withLimits(others, reach, isCut), x, y, { reach, isCut })
    if (Number.isNaN(guess)) return
    const source = section ?? `hole ${index}`
    const add = (to: Map<string, number[]>, miss: number) => to.set(source, [...(to.get(source) ?? []), miss])
    add(misses, Math.abs(guess - value))
    const rest = known.filter(far)
    add(flat, Math.abs(rest.reduce((sum, each) => sum + each.value, 0) / rest.length - value))
  })
  // A section counts once, however many places were read along it.
  const middles = (of: Map<string, number[]>) => middleOf([...of.values()].map(middleOf))
  return {
    holes: known.filter(({ section }) => !section).length,
    sections: new Set(known.flatMap(({ section }) => section ?? [])).size,
    tested: misses.size,
    miss: middles(misses),
    flatMiss: middles(flat),
  }
}

export interface Layer {
  name: string
  /** The loose ground, or a bed below it. */
  cover: boolean
  /** Metres up at each node, row by row from the north; NaN where it is not drawn. */
  top: Float32Array
  base: Float32Array
  check: LayerCheck
}
export interface LayerModel {
  /** The north-west node, in the report's own metres. */
  east: number
  south: number
  step: number
  columns: number
  rows: number
  /** From the top down. */
  layers: Layer[]
  reach: number
}

/** The offered distance that joins nine in ten holes to a neighbour, with some to spare. */
export function usualLayerReach(holes: readonly LayerHole[]): number {
  const nearest = holes
    .map(({ top }) => {
      const away = holes
        .map((other) => Math.hypot(other.top[0] - top[0], other.top[2] - top[2]))
        .filter((metres) => metres >= SAME_PAD_M)
      return away.length ? Math.min(...away) : NaN
    })
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const wanted = 1.5 * (nearest[Math.floor((nearest.length - 1) * 0.9)] ?? 0)
  return LAYER_REACHES.find((metres) => metres >= wanted) ?? LAYER_REACHES[LAYER_REACHES.length - 1]
}

const onMap = ([east, , south]: Point) => ({ x: east, y: south })

/** Where rock starts, as metres of loose ground: its thickness carries between holes better than its level does. */
const coverSaid = (holes: readonly LayerHole[]): Said[] =>
  holes.flatMap(({ top, end, rock, shortOfRock }): Said[] =>
    rock
      ? [{ ...onMap(rock), value: top[1] - rock[1], start: top }]
      : shortOfRock
        ? [{ ...onMap(end), value: top[1] - end[1], start: top, limit: 'least' }]
        : [],
  )

/** What each hole says of a bed's top, its thickness, and whether it is there at all. */
function bedSaid(
  holes: readonly LayerHole[],
  keys: readonly string[],
  index: number,
  { loose, named }: Pick<ReturnType<typeof bedOrder>[number], 'loose' | 'named'>,
) {
  const key = keys[index]
  const tops: Said[] = []
  const whole: Said[] = []
  const part: Said[] = []
  const present: Said[] = []
  /** Named only in sections: a log that uses the word means the rock, not this bed. */
  const inSections = holes.some(({ section, beds }) => section && beds.some((bed) => bed.key === key))
  for (const { top: start, end, rock, beds, section, topsOnly } of holes) {
    const said = (at: Point, value: number, limit?: Said['limit']): Said => ({
      ...onMap(at),
      value,
      start,
      section,
      limit,
    })
    const heightOf = (at: Point) => (loose ? start[1] - at[1] : at[1])
    const found = beds.filter((bed) => bed.key === key)
    if (found.length > 1 || (inSections && !named && !section)) continue
    if (found.length) {
      const [{ top, base, worn, open }] = found
      tops.push(said(top, heightOf(top), worn ? 'least' : undefined))
      ;(worn || open ? part : whole).push(said(top, Math.max(0, top[1] - base[1])))
      present.push(said(top, 1))
      continue
    }
    if (topsOnly) continue
    const places = beds.flatMap((bed) => (keys.includes(bed.key) ? [{ bed, place: keys.indexOf(bed.key) }] : []))
    const above = places.filter(({ place }) => place < index).at(-1)
    const below = places.find(({ place }) => place > index)?.bed.top ?? (loose ? rock : null)
    if (below && (above || loose)) present.push(said(below, 0))
    else if (above) tops.push(said(end, heightOf(end), loose ? 'least' : 'most'))
  }
  // A bed only ever met worn down still has to be drawn from somewhere.
  if (!tops.some(({ limit }) => !limit)) for (const each of tops) if (each.limit === 'least') delete each.limit
  return { tops, thick: whole.length ? whole : part, present }
}

/** Whether the bed after this one lies right on it in most of the holes with both. */
function touches(holes: readonly LayerHole[], key: string, next: string) {
  let [both, touching] = [0, 0]
  for (const { beds } of holes) {
    const upper = beds.findIndex((bed) => bed.key === key)
    if (upper < 0 || !beds.some((bed) => bed.key === next)) continue
    both++
    const under = beds[upper + 1]
    if (under?.key === next && Math.hypot(...under.top.map((at, axis) => at - beds[upper].base[axis])) <= TOUCHING_M)
      touching++
  }
  return both > 0 && touching * 2 > both
}

/**
 * The layers on a grid. A node is filled where at least two holes within `reach` speak for it; a bed is not
 * carried across a fault, which is taken where it would be at that bed's usual level.
 * `groundAt` is the height of the ground by metres east and south, NaN where unknown. The layers cover the ground
 * between the holes, or between the `over` places where the holes stand well outside what is asked about.
 */
export function layerModel(
  holes: readonly LayerHole[],
  reach: number,
  faults: readonly Fault[] = [],
  groundAt: ((east: number, south: number) => number) | null = null,
  over: readonly Point[] | null = null,
): LayerModel {
  const order = bedOrder(holes)
  const keys = order.map(({ key }) => key)
  const cover = coverSaid(holes)
  const hasCover = cover.filter(({ limit }) => !limit).length > 1
  const used = holes.filter(
    ({ rock, shortOfRock, beds }) => (hasCover && (rock || shortOfRock)) || beds.some(({ key }) => keys.includes(key)),
  )
  if (!used.length || (!hasCover && !keys.length))
    return { east: 0, south: 0, step: 1, columns: 0, rows: 0, layers: [], reach }
  const places = over ?? used.flatMap(({ top, end }) => [top, end])
  const ends = (axis: 0 | 2) => {
    const all = places.map((place) => place[axis])
    return [Math.min(...all), Math.max(...all)]
  }
  const widest = Math.max(...([0, 2] as const).map((axis) => ends(axis)[1] - ends(axis)[0]))
  // Between the holes, not past them: the ground they surround, and enough round it to show one row of holes.
  const margin = Math.max((over ? 0 : reach) * PAST_HOLES, 2 * SMALLEST_STEP_M, (2 * widest) / MOST_NODES)
  const around = hullRing(
    places.flatMap(([x, , y]) =>
      Array.from({ length: 8 }, (_, turn) => {
        const angle = (turn * Math.PI) / 4
        return [x + margin * Math.cos(angle), y + margin * Math.sin(angle)]
      }),
    ),
  )
  const range = (axis: 0 | 2) => [ends(axis)[0] - margin, ends(axis)[1] + margin]
  const [west, east] = range(0)
  const [north, south] = range(2)
  const step = Math.max(SMALLEST_STEP_M, Math.max(east - west, south - north) / MOST_NODES)
  const columns = Math.ceil((east - west) / step) + 1
  const rows = Math.ceil((south - north) / step) + 1
  const collars = holes.filter(({ underground }) => !underground).map(({ top }) => ({ ...onMap(top), value: top[1] }))
  const coverReadings = withLimits(cover, reach, null)
  const upright = barrierIndex(barriersAt(faults, 0))
  const beds = order.map(({ name, loose, named }, index) => {
    const { tops, thick, present } = bedSaid(used, keys, index, { loose, named })
    // Loose ground was laid over old faults, so only beds of rock step at them.
    const cut = loose
      ? null
      : faults.some(({ slope }) => slope)
        ? barrierIndex(barriersAt(faults, tops.reduce((sum, { value }) => sum + value, 0) / (tops.length || 1)))
        : upright
    return {
      name,
      loose,
      near: { reach, isCut: cut },
      tops: withLimits(tops, reach, cut),
      thick,
      present,
      check: checkOf(tops, reach, cut),
      sealed: index + 1 < keys.length && touches(used, keys[index], keys[index + 1]),
    }
  })
  const blank = () => new Float32Array(columns * rows).fill(NaN)
  const covering: Layer = {
    name: 'Loose ground',
    cover: true,
    top: blank(),
    base: blank(),
    check: checkOf(cover, reach, null),
  }
  const layers = beds.map(({ name, check }): Layer => ({ name, cover: false, top: blank(), base: blank(), check }))
  for (let row = 0, node = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, node++) {
      const [x, y] = [west + column * step, north + row * step]
      if (!pointInRing(x, y, around)) continue
      const thickness = hasCover ? valueAt(coverReadings, x, y, { reach, least: 2 }) : NaN
      const mapped = groundAt?.(x, y) ?? NaN
      const ground = Number.isNaN(mapped) ? valueAt(collars, x, y, { reach }) : mapped
      const rock = ground - thickness
      const known = !Number.isNaN(rock)
      if (known) {
        covering.top[node] = ground
        covering.base[node] = rock
      }
      // Nothing is drawn above the ground, nor a bed of rock above where rock starts.
      let roof = Number.isNaN(ground) ? Infinity : ground
      let last = -1
      beds.forEach(({ loose, near, tops, thick, present, sealed }, index) => {
        if (!loose && known) roof = Math.min(roof, rock)
        if (!(valueAt(present, x, y, near) >= 0.5)) return
        const said = valueAt(tops, x, y, { ...near, least: 2 })
        const level = loose ? ground - said : said
        if (Number.isNaN(level)) return
        const floor = loose && known ? rock : -Infinity
        const top = Math.max(floor, Math.min(level, roof))
        const base = Math.max(floor, Math.min(level - valueAt(thick, x, y), roof))
        // Reaching down to this one closes the sliver that two separate surfaces leave between them.
        if (last === index - 1 && last >= 0 && beds[last].sealed) layers[last].base[node] = top
        layers[index].top[node] = top
        layers[index].base[node] = base
        // The part of the loose ground that has no name of its own is only what lies over the first that has.
        if (loose && known && (last < 0 || !beds[last].loose)) covering.base[node] = top
        roof = sealed ? top : base
        last = index
      })
      if (known) {
        const lowest = beds.reduce(
          (at, { loose }, index) => (loose && !Number.isNaN(layers[index].top[node]) ? index : at),
          -1,
        )
        if (lowest >= 0) layers[lowest].base[node] = rock
      }
    }
  return {
    east: west,
    south: north,
    step,
    columns,
    rows,
    layers: [...(hasCover ? [covering] : []), ...layers].filter(({ top }) => top.some((up) => !Number.isNaN(up))),
    reach,
  }
}

export interface Solid {
  positions: Float32Array
  indices: Uint32Array
}
const THINNEST_M = 0.01

/** A layer as one closed body: its top, its underside and walls where it ends. */
export function solidOf({ east, south, step, columns, rows }: LayerModel, { top, base }: Layer): Solid {
  const positions: number[] = []
  const indices: number[] = []
  const known = (column: number, row: number) =>
    column >= 0 &&
    row >= 0 &&
    column + 1 < columns &&
    row + 1 < rows &&
    [0, 1, columns, columns + 1].every((on) => !Number.isNaN(top[row * columns + column + on])) &&
    [0, 1, columns, columns + 1].some((on) => {
      const node = row * columns + column + on
      return top[node] - base[node] > THINNEST_M
    })
  /** Every face has corners of its own, so its edges stay sharp. */
  const faces = new Map<string, number>()
  const corner = (sheet: string, column: number, row: number, levels: Float32Array) => {
    const name = `${sheet} ${column} ${row}`
    let at = faces.get(name)
    if (at === undefined) {
      at = positions.length / 3
      faces.set(name, at)
      positions.push(east + column * step, levels[row * columns + column], south + row * step)
    }
    return at
  }
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, a, c, d)
  for (let row = 0; row + 1 < rows; row++)
    for (let column = 0; column + 1 < columns; column++) {
      if (!known(column, row)) continue
      const around = [
        [column, row],
        [column, row + 1],
        [column + 1, row + 1],
        [column + 1, row],
      ] as const
      const [a, b, c, d] = around.map(([x, y]) => corner('top', x, y, top))
      quad(a, b, c, d)
      const [e, f, g, h] = around.map(([x, y]) => corner('base', x, y, base))
      quad(h, g, f, e)
      const beside = [known(column - 1, row), known(column, row + 1), known(column + 1, row), known(column, row - 1)]
      beside.forEach((is, wall) => {
        if (is) return
        const [from, to] = [around[wall], around[(wall + 1) % 4]]
        const sheet = wall % 2 ? 'south' : 'east'
        quad(
          corner(`${sheet} top`, ...from, top),
          corner(`${sheet} base`, ...from, base),
          corner(`${sheet} base`, ...to, base),
          corner(`${sheet} top`, ...to, top),
        )
      })
    }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}

/** The layer where a slice's middle cuts it, as an upright sheet. */
export function cutOf(model: LayerModel, { top, base }: Layer, slice: Slice): Solid {
  const { east, south, step, columns, rows } = model
  const [rightEast, , rightSouth] = across(slice)
  const [alongEast, alongSouth] = [rightSouth, -rightEast]
  const from = [slice.through[0] + rightEast * slice.offset, slice.through[2] + rightSouth * slice.offset]
  const level = (levels: Float32Array, x: number, y: number) => {
    const [column, row] = [(x - east) / step, (y - south) / step]
    const [left, up] = [Math.floor(column), Math.floor(row)]
    if (left < 0 || up < 0 || left + 1 >= columns || up + 1 >= rows) return NaN
    const at = (right: number, below: number) => levels[(up + below) * columns + left + right]
    const [a, b] = [0, 1].map((below) => at(0, below) + (at(1, below) - at(0, below)) * (column - left))
    return a + (b - a) * (row - up)
  }
  const half = Math.hypot(columns, rows) * step + Math.hypot(from[0] - east, from[1] - south)
  const positions: number[] = []
  const indices: number[] = []
  let last = false
  for (let away = -half; away <= half; away += step / 2) {
    const [x, y] = [from[0] + alongEast * away, from[1] + alongSouth * away]
    const [high, low] = [level(top, x, y), level(base, x, y)]
    const is = high - low > THINNEST_M
    if (is) {
      const at = positions.length / 3
      positions.push(x, high, y, x, low, y)
      if (last) indices.push(at - 2, at - 1, at + 1, at - 2, at + 1, at)
    }
    last = is
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}
