import { EMPTY_REVIEW, type TreeReview } from '../types'
import { assessStem, type StemAssessment } from '../stems/assessment'
import type { Fits } from '../stems/scan'
import clip from 'polygon-clipping'
import { buck, exampleSorts, type Product } from '@/lib/forestry/timberVolume/taper/bucking'
import {
  area,
  bounds,
  frame,
  grid,
  pixels,
  rectangle,
  inside,
  type Shape,
  type Mix,
  type Stand,
  type Surface,
  type XY,
} from './grid'
import { delineate, crownEdges, type Peak } from './crowns'
import {
  combine,
  diameter,
  features,
  leader,
  predict,
  summary,
  type Summary,
  type Forest,
  type Weighted,
} from './model'
import { cellStock, donorStock, peakMass, type Mass } from './biomass'
import { recover } from './recovery'
import { cluster } from './stands'

export const defaults = {
  squares: false,
  sigma: 0.4,
  minStand: 0.4,
  maxStand: 2,
  closure: 40,
  minHeight: 15,
  minAge: 80,
  carbon: 0.47,
  species: '',
  zone: '',
  sorts: exampleSorts.map((p) => ({ ...p })) as Product[],
}
export type Settings = typeof defaults
type Support = 'modelled' | 'open' | 'missing' | 'uncertain'
interface Tree extends Peak {
  stem: StemAssessment
  observations: TreeReview
  key: string
  cell: string
  xy: XY
  species: string
  zone: string
  dbh: number
  extrapolated: boolean
  mass: Mass | null
  cut: ReturnType<typeof buck>
}
interface Cell extends Weighted {
  id: string
  stand: string
  shape: Shape
  total: number
  observed: number
  support: Support
  cover: number | null
  context: number
  x: number[]
  abaSph: number | null
  abaNet: number | null
  outside: boolean
  summary: Summary | null
  mix: Mix
  vri: Stand | null
  overlap: boolean
  trees: Tree[]
  winter: string
  stock: ReturnType<typeof cellStock>
  carbon: number | null
  vriFraction: number
}
export type { Cell, Tree }

function context(s: Surface, shape: Shape) {
  const total = area(shape),
    mix: Mix = {}
  let best = 0,
    covered = 0,
    vri: Stand | null = null
  for (const stand of s.stands) {
    const share = area(clip.intersection(shape, stand.polygons)) / total
    if (share < 1e-8) continue
    covered += share
    if (share > best) {
      best = share
      vri = stand
    }
    for (const [k, v] of Object.entries(stand.mix)) mix[k] = (mix[k] ?? 0) + share * v
  }
  const known = Object.values(mix).reduce((a, b) => a + b, 0)
  if (covered > 1.001 || known > 100.1) return { vri: null, mix: { UNK: 100 }, overlap: true, vriFraction: 0 }
  if (known < 99.99) mix.UNK = 100 - known
  return { vri, mix, overlap: false, vriFraction: best }
}
function missing(s: Surface, shape: Shape) {
  const [w, b, e, t] = bounds(shape)
  let lost = 0
  for (let y = Math.floor(b); y < t; y++) {
    let start: number | undefined
    for (let x = Math.floor(w); x <= Math.ceil(e); x++) {
      const bad =
        x < e &&
        (x < s.x ||
          x >= s.x + s.width ||
          y >= s.y ||
          y < s.y - s.height ||
          !Number.isFinite(s.canopy[(s.y - y - 1) * s.width + x - s.x]))
      if (bad) start ??= x
      else if (start !== undefined) {
        lost += area(clip.intersection(shape, rectangle(start, y, x, y + 1)))
        start = undefined
      }
    }
  }
  return Math.min(lost, area(shape))
}
function winter(vri: Stand | null, cover: number | null, p95: number, s: Settings) {
  if (vri?.age == null || vri.height == null || vri.closure == null || cover == null) return 'Unknown'
  const a = vri.age >= s.minAge && vri.closure >= s.closure && vri.height >= s.minHeight
  const b = cover >= s.closure && p95 >= s.minHeight
  return a ? (b ? 'Both' : 'VRI only') : b ? 'Canopy only' : 'Neither'
}
function tree(s: Surface, p: Peak, cell: string, xy: XY, model: Forest, settings: Settings): Tree {
  const stands = s.stands.filter((v) => v.polygons.some((poly) => inside(poly, ...xy)))
  const v = stands.length === 1 ? stands[0] : null
  const species = settings.species || leader(v?.mix ?? {}),
    zone = settings.zone || v?.zone || ''
  const fit = diameter(model, p)
  const cut = species && zone ? buck({ species, bec: zone, dbhCm: fit.dbh, heightM: p.h }, settings.sorts) : null
  const stem = assessStem({
    height: p.h,
    area: p.area,
    width: Math.sqrt((4 * p.area) / Math.PI),
    boundary: !!p.clipped,
    review: EMPTY_REVIEW,
    model,
  })
  return {
    ...p,
    ...fit,
    stem,
    observations: EMPTY_REVIEW,
    mass: null,
    key: 'T' + p.pixel,
    cell,
    xy,
    species,
    zone,
    cut,
  }
}
export function runInventory(s: Surface, shape: Shape, model: Forest, settings: Settings) {
  frame(shape)
  if (
    !(
      settings.minStand > 0 &&
      settings.maxStand >= Math.max(0.04, settings.minStand) &&
      settings.maxStand <= 20 &&
      settings.sigma >= 0.2 &&
      settings.sigma <= 2 &&
      settings.carbon >= 0 &&
      settings.carbon <= 1 &&
      settings.minHeight >= 0 &&
      settings.minAge >= 0 &&
      settings.closure >= 0 &&
      settings.closure <= 100
    )
  )
    throw Error('Check stand targets, screening thresholds, carbon fraction and smoothing.')
  if (!settings.sorts.length) throw Error('Provide a log schedule.')
  buck({ species: 'PL', bec: 'SBS', dbhCm: 20, heightM: 20 }, settings.sorts)
  const { tops, labels } = delineate(s, settings.sigma)
  const stocks = donorStock(model, settings.carbon)
  const selected = new Map<number, Tree>()
  const cells: Cell[] = []
  for (const { poly, piece } of grid(shape, settings.squares)) {
    const id = (settings.squares ? 'G' : 'H') + String(cells.length + 1).padStart(3, '0')
    const part = [piece],
      total = area(part) / 1e4,
      observed = Math.max(0, total - missing(s, part) / 1e4)
    const z: number[] = [],
      peaks: Peak[] = [],
      trees: Tree[] = []
    let count = 0,
      valid = 0,
      covered = 0
    pixels(poly, s, (i, x, y) => {
      count++
      if (!Number.isFinite(s.canopy[i])) return
      z.push(s.canopy[i])
      const p = tops.get(i)
      if (p) peaks.push(p)
      if (!inside(piece, x, y)) return
      valid++
      if (s.canopy[i] > 3) covered++
      if (p && !selected.has(p.id)) {
        const t = tree(s, p, id, [x, y], model, settings)
        selected.set(p.id, t)
        trees.push(t)
      }
    })
    const frac = z.length / count,
      x = z.length ? features(z, peaks) : []
    const cover = valid ? (100 * covered) / valid : null
    const support: Support =
      frac < 0.95 || observed < 0.95 * total ? 'missing' : !x[1] ? (s.estimated ? 'uncertain' : 'open') : 'modelled'
    const fit = support === 'modelled' ? predict(model, x) : null
    const weights = fit?.weights ?? new Float64Array(0),
      ha = fit ? observed : 0
    const info = context(s, part)
    const stock = cellStock(stocks, weights, ha)
    for (const t of trees) t.mass = peakMass(stock.mix, t.dbh, t.h, settings.carbon)
    cells.push({
      id,
      shape: part,
      stand: '',
      total,
      observed,
      support,
      stock,
      context: frac,
      x,
      cover,
      trees,
      ...info,
      weights,
      ha,
      summary: fit ? summary(model, { weights, ha }) : null,
      outside: fit?.outside ?? false,
      abaSph: fit?.abaSph ?? null,
      abaNet: fit?.abaNet ?? null,
      carbon: info.vriFraction >= 0.5 && info.vri?.biomass != null ? info.vri.biomass * settings.carbon : null,
      winter:
        info.vriFraction < 0.5 || support === 'missing' || support === 'uncertain'
          ? 'Unknown'
          : winter(info.vri, cover, x[2], settings),
    })
  }
  if (!cells.some((c) => c.observed > 1e-9))
    throw Error('No valid canopy pixels intersect this property. Check the raster and boundary.')
  if (Math.abs(cells.reduce((n, c) => n + c.total, 0) * 1e4 - area(shape)) > 0.01)
    throw Error('Clipped areas disagree. Check the boundary.')
  crownEdges(s, labels, selected)
  const groups = cluster(cells, settings.minStand, settings.maxStand)
  const roll = (cs: Cell[]) => {
    const pool = combine(
      model,
      cs.filter((c) => c.ha > 0),
    )
    return pool.ha ? summary(model, pool) : null
  }
  const stands = groups.map((g) => ({ id: g.id, shape: g.shape, summary: roll(g.cells)! }))
  const property = roll(cells)
  const reconstructed = reconstruct(cells, settings)
  const stemModel = { diameter: model.diameter, limits: model.limits }
  return {
    s,
    shape,
    cells,
    stands,
    property,
    reconstructed,
    settings,
    stemModel,
    review: recover(s, cells, tops.keys()),
  }
}
export type Inventory = ReturnType<typeof runInventory>

/** Attach evidence to the exact run that supplied the candidate. Never re-buck
 * logs or re-estimate stand stock from an inspection overlay. */
export function withStemEvidence(data: Inventory, reviews: Record<string, TreeReview>, fits?: Fits): Inventory {
  if (!fits && !Object.keys(reviews).length) return data
  const cells = data.cells.map((c) => ({
    ...c,
    trees: c.trees.map((t) => {
      const fit = fits?.[t.key],
        observations = reviews[t.key] ?? EMPTY_REVIEW
      if (!fit && !reviews[t.key]) return t
      const stem = assessStem({
        height: t.h,
        area: t.area,
        width: Math.sqrt((4 * t.area) / Math.PI),
        boundary: !!t.clipped,
        review: observations,
        model: data.stemModel,
        fit,
      })
      return { ...t, stem, observations }
    }),
  }))
  return { ...data, cells }
}

// A separate hypothetical cut from class means and stand composition. Never add this to mapped logs.
function reconstruct(cells: Cell[], settings: Settings) {
  const rows = []
  for (const c of cells) {
    if (!c.summary) continue
    const zone = settings.zone || c.vri?.zone || ''
    const mix = settings.species ? { [settings.species]: 100 } : c.mix
    for (const group of c.summary.classes) {
      if (!group.count || !group.dbh || !group.height) continue
      for (const [species, pct] of Object.entries(mix)) {
        const weight = (group.count * pct) / 100
        const cut =
          species === 'UNK' || !zone
            ? null
            : buck({ species, bec: zone, dbhCm: group.dbh, heightM: group.height }, settings.sorts)
        rows.push({ cell: c.id, lo: group.lo, species, zone, weight, cut })
      }
    }
  }
  return rows
}
