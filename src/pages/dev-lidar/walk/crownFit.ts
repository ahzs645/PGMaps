/**
 * What each surveyed tree is drawn as (`docs/lidar-walk.md`, Trees): the conifer drawing whose outline comes nearest
 * the tree's own returns, and the factors that move that drawing's branches out or in to meet them. A drawing choice:
 * the species picked is the best shape on hand, never a finding. DOM-free and network-free.
 */
import type { PackageSpeciesId } from '@/lib/engines/packageSpecies'
import { bearing, type CrownProfile } from '@/lib/forestry/crownGeometry'
import type { Crown } from '@/lib/forestry/forestScene'

/** Height bins of an outline. */
export const OUTLINE_BINS = 20
const SECTORS = 8
const ROWS = 3

/**
 * How far the foliage of each drawing reaches from its stem, lowest twentieth of its height first, in thousandths of
 * its crown width: the mean of the species' three drawings. Conifers that grow in Plumas County, or stand in for one
 * (the redcedar for incense cedar). `walk.test.ts` works these out again from the drawings.
 */
export const DRAWN_OUTLINES = {
  ponderosaPine: [0, 0, 0, 0, 0, 0, 0, 0, 334, 348, 449, 440, 425, 410, 401, 359, 297, 226, 136, 64],
  douglasFir: [0, 0, 0, 60, 200, 350, 395, 415, 374, 375, 355, 323, 299, 252, 202, 192, 162, 111, 72, 34],
  fir: [0, 146, 372, 406, 414, 390, 362, 345, 314, 290, 265, 243, 220, 198, 161, 136, 113, 84, 50, 34],
  pine: [0, 0, 0, 0, 0, 0, 0, 0, 188, 341, 408, 444, 430, 423, 423, 364, 290, 241, 159, 71],
  westernRedcedar: [498, 477, 509, 476, 420, 403, 378, 347, 333, 298, 287, 251, 232, 201, 169, 142, 112, 87, 62, 29],
} as const satisfies Partial<Record<PackageSpeciesId, readonly number[]>>
type Drawn = keyof typeof DRAWN_OUTLINES

export type CrownDrawing = { species: PackageSpeciesId; shape: CrownProfile }

/** A return belongs to the nearest stem, by crown radii, within this many. */
const LIMIT = 1.6
/** Lower returns are as likely to be brush. */
const LOWEST = 1.5
/** Fewer returns, or a shorter tree, and the crown's measured outline is used as it is. */
const LEAST = 200
const SHORTEST = 8
/** Factors stay within these, so that no gap takes a limb off and no spray is drawn out. */
const SMALLEST = 0.3
const LARGEST = 2.2

/** The returns of each crown, as places in `points`. */
export function crownReturns(crowns: readonly Crown[], points: Int16Array): number[][] {
  const CELL = 4
  const cells = new Map<number, number[]>()
  const cell = (v: number) => Math.floor(v / CELL) + 512
  crowns.forEach(([east, north, , , width], t) => {
    const reach = (LIMIT * width) / 2
    for (let j = cell(north - reach); j <= cell(north + reach); j++)
      for (let i = cell(east - reach); i <= cell(east + reach); i++) {
        const k = j * 1024 + i
        if (cells.has(k)) cells.get(k)!.push(t)
        else cells.set(k, [t])
      }
  })
  const own: number[][] = crowns.map(() => [])
  for (let p = 0; p < points.length; p += 4) {
    const height = points[p + 3] / 100
    if (height < LOWEST) continue
    const east = points[p] / 100
    const north = points[p + 1] / 100
    let best = LIMIT
    let owner = -1
    for (const t of cells.get(cell(north) * 1024 + cell(east)) ?? []) {
      if (height > crowns[t][3] * 1.08) continue
      const d = Math.hypot(east - crowns[t][0], north - crowns[t][1]) / (crowns[t][4] / 2)
      if (d < best) {
        best = d
        owner = t
      }
    }
    if (owner >= 0) own[owner].push(p)
  }
  return own
}

/** Metres nine in ten of a tree's returns lie within, by height bin and direction; 0 where there are none. */
export function returnsOutline([east, north, , height]: Crown, points: Int16Array, own: readonly number[]) {
  const bins: number[][] = Array.from({ length: OUTLINE_BINS * SECTORS }, () => [])
  for (const p of own) {
    const dx = points[p] / 100 - east
    const dy = points[p + 1] / 100 - north
    const bin = Math.max(0, Math.min(OUTLINE_BINS - 1, Math.floor((points[p + 3] / 100 / height) * OUTLINE_BINS)))
    bins[bin * SECTORS + (Math.round(bearing(dx, dy)) & 7)].push(Math.hypot(dx, dy))
  }
  return Float32Array.from(bins, (found) =>
    found.length < 2 ? 0 : found.sort((a, b) => a - b)[Math.floor(0.9 * found.length)],
  )
}

/** The share of each height row (centred at 3/8, 5/8 and 7/8 of the height) an engine gives a point in this bin. */
function rowShares(bin: number): readonly [number, number, number] {
  const at = Math.max(0, Math.min(2, ((bin + 0.5) / OUTLINE_BINS - 0.375) * 4))
  return [Math.max(0, 1 - at), 1 - Math.abs(at - 1), Math.max(0, at - 1)]
}
const SHARES = Array.from({ length: OUTLINE_BINS }, (_, bin) => rowShares(bin))

/**
 * The factors (three rows of eight directions) that bring a drawing's outline nearest the returns': least squares over
 * the height bins of each direction, leaning a little on that direction's mean so that a thin row stays in line.
 */
function fitFactors(outline: ArrayLike<number>, measured: Float32Array): Float32Array {
  const factors = new Float32Array(ROWS * SECTORS)
  for (let k = 0; k < SECTORS; k++) {
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    const y = [0, 0, 0]
    let along = 0
    let square = 0
    for (let bin = 0; bin < OUTLINE_BINS; bin++) {
      const drawn = outline[bin]
      const wanted = measured[bin * SECTORS + k]
      along += drawn * wanted
      square += drawn * drawn
      for (let i = 0; i < ROWS; i++) {
        y[i] += SHARES[bin][i] * drawn * wanted
        for (let j = 0; j < ROWS; j++) A[i * ROWS + j] += SHARES[bin][i] * SHARES[bin][j] * drawn * drawn
      }
    }
    const mean = square ? along / square : 1
    const lean = 0.05 * square
    for (let i = 0; i < ROWS; i++) {
      A[i * ROWS + i] += lean
      y[i] += lean * mean
    }
    // Relaxation: the rows overlap little, so a dozen rounds settle it.
    const f = [mean, mean, mean]
    for (let round = 0; round < 12; round++)
      for (let i = 0; i < ROWS; i++) {
        let rest = y[i]
        for (let j = 0; j < ROWS; j++) if (j !== i) rest -= A[i * ROWS + j] * f[j]
        if (A[i * ROWS + i]) f[i] = Math.max(SMALLEST, Math.min(LARGEST, rest / A[i * ROWS + i]))
      }
    for (let i = 0; i < ROWS; i++) factors[i * SECTORS + k] = f[i]
  }
  return factors
}

/** A drawing's outline in metres once its branches are moved by `factors`. */
export function movedOutline(outline: ArrayLike<number>, factors: ArrayLike<number>): Float32Array {
  const out = new Float32Array(OUTLINE_BINS * SECTORS)
  for (let bin = 0; bin < OUTLINE_BINS; bin++)
    for (let k = 0; k < SECTORS; k++)
      out[bin * SECTORS + k] =
        outline[bin] * SHARES[bin].reduce((sum, share, row) => sum + share * factors[row * SECTORS + k], 0)
  return out
}

/** How much of two outlines' volumes they share: 1 when they are the same. */
export function outlineOverlap(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let both = 0
  let either = 0
  for (let i = 0; i < a.length; i++) {
    both += Math.min(a[i], b[i]) ** 2
    either += Math.max(a[i], b[i]) ** 2
  }
  return either ? both / either : 0
}

/** The drawing for each crown, or null where the returns are too few to choose one by. */
export function drawCrowns(crowns: readonly Crown[], points: Int16Array): (CrownDrawing | null)[] {
  const own = crownReturns(crowns, points)
  return crowns.map((crown, t) => {
    const [, , , height, width] = crown
    if (height < SHORTEST || own[t].length < LEAST) return null
    const measured = returnsOutline(crown, points, own[t])
    let best: { species: Drawn; factors: Float32Array } | null = null
    let score = 0
    for (const species of Object.keys(DRAWN_OUTLINES) as Drawn[]) {
      const outline = DRAWN_OUTLINES[species].map((r) => (r / 1000) * width)
      const factors = fitFactors(outline, measured)
      const overlap = outlineOverlap(movedOutline(outline, factors), measured)
      if (overlap > score) {
        score = overlap
        best = { species, factors }
      }
    }
    if (!best) return null
    // An engine multiplies a direction's reach by its row's factor.
    const { species, factors } = best
    const reach = Float32Array.from({ length: SECTORS }, (_, k) => (factors[k] + factors[k + 8] + factors[k + 16]) / 3)
    return {
      species,
      shape: { reach, branches: factors.map((f, i) => f / reach[i & 7]), samples: own[t].length },
    }
  })
}
