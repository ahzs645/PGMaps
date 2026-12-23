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
/** Centres of the rows an engine moves branches by, as shares of the height, and the most it may move each. */
const ROWS = [0.375, 0.625, 0.875, 0.97]
const LARGEST = [2.2, 2.2, 2.5, 4]
/** So that no gap takes a limb off. */
const SMALLEST = 0.3

/**
 * How far the foliage of each drawing reaches from its stem, lowest twentieth of its height first, in thousandths of
 * its crown width: for a species, the mean of its three drawings (conifers that grow in Plumas County, or stand in for
 * one, as the redcedar for incense cedar); then TreeGen's trees by name (`scripts/trees/bake-survey.ts`), whose tops
 * are fuller. `walk.test.ts` works these out again from the drawings.
 */
export const DRAWN_OUTLINES = {
  ponderosaPine: [0, 0, 0, 0, 0, 0, 0, 0, 334, 348, 449, 440, 425, 410, 401, 359, 297, 226, 136, 64],
  douglasFir: [0, 0, 0, 60, 200, 350, 395, 415, 374, 375, 355, 323, 299, 252, 202, 192, 162, 111, 72, 34],
  fir: [0, 146, 372, 406, 414, 390, 362, 345, 314, 290, 265, 243, 220, 198, 161, 136, 113, 84, 50, 34],
  pine: [0, 0, 0, 0, 0, 0, 0, 0, 188, 341, 408, 444, 430, 423, 423, 364, 290, 241, 159, 71],
  westernRedcedar: [498, 477, 509, 476, 420, 403, 378, 347, 333, 298, 287, 251, 232, 201, 169, 142, 112, 87, 62, 29],
  lodgepolePine_80_734: [0, 0, 0, 144, 381, 428, 458, 460, 445, 449, 428, 408, 404, 386, 359, 343, 285, 227, 138, 111],
  nobleFir_80_21: [0, 65, 395, 443, 438, 457, 467, 472, 419, 389, 382, 354, 300, 297, 259, 246, 215, 180, 117, 82],
  ponderosaPine_150_21: [0, 0, 0, 0, 0, 0, 225, 403, 432, 453, 436, 452, 442, 409, 391, 333, 272, 220, 151, 75],
  sugarPine_0_88: [0, 0, 0, 0, 115, 356, 441, 436, 440, 439, 417, 403, 369, 352, 300, 287, 223, 175, 121, 64],
  subalpineFir_150_734: [
    0, 478, 496, 462, 463, 441, 437, 428, 436, 394, 396, 339, 327, 292, 268, 242, 215, 165, 114, 95,
  ],
  ponderosaPine_250_734: [0, 0, 0, 0, 0, 0, 180, 287, 448, 459, 434, 430, 427, 376, 353, 317, 284, 205, 120, 90],
  jeffreyPine_0_734: [0, 0, 93, 355, 433, 468, 461, 443, 458, 432, 424, 401, 376, 355, 313, 284, 275, 202, 109, 87],
  ponderosaPine_150_88: [0, 0, 0, 0, 0, 0, 215, 340, 427, 421, 453, 446, 429, 364, 343, 313, 261, 224, 150, 96],
  grandFir_250_88: [0, 0, 224, 403, 452, 457, 453, 425, 374, 329, 320, 303, 288, 260, 248, 206, 193, 147, 108, 64],
  lodgepolePine_80_21: [0, 0, 0, 0, 240, 408, 453, 426, 452, 455, 456, 423, 418, 407, 365, 332, 281, 251, 166, 139],
} as const satisfies Record<string, readonly number[]>
export type Drawn = keyof typeof DRAWN_OUTLINES

/** The species whose colours each TreeGen tree has, which an engine without that tree draws. */
export const TREEGEN_LIKE: Partial<Record<Drawn, PackageSpeciesId>> = {
  lodgepolePine_80_734: 'pine',
  nobleFir_80_21: 'fir',
  ponderosaPine_150_21: 'ponderosaPine',
  sugarPine_0_88: 'pine',
  subalpineFir_150_734: 'fir',
  ponderosaPine_250_734: 'ponderosaPine',
  jeffreyPine_0_734: 'ponderosaPine',
  ponderosaPine_150_88: 'ponderosaPine',
  grandFir_250_88: 'fir',
  lodgepolePine_80_21: 'pine',
}

/** `drawing` names an engine's drawing; without one the tree is drawn as its `species`. */
export type CrownDrawing = { species: PackageSpeciesId; drawing?: string; shape: CrownProfile }

/** A return belongs to the nearest stem, by crown radii, within this many. */
const LIMIT = 1.6
/** Lower returns are as likely to be brush. */
const LOWEST = 1.5
/** Fewer returns, or a shorter tree, and the crown's measured outline is used as it is. */
const LEAST = 200
const SHORTEST = 8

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

/** The share of each height row an engine gives a point in this bin: the rows either side of it, by how near each is. */
function rowShares(bin: number): number[] {
  const height = Math.max(ROWS[0], Math.min(ROWS[ROWS.length - 1], (bin + 0.5) / OUTLINE_BINS))
  return ROWS.map((centre, row) => {
    const next = ROWS[height < centre ? row - 1 : row + 1] ?? centre + 1
    return Math.max(0, 1 - (height - centre) / (next - centre))
  })
}
const N = ROWS.length
const SHARES = Array.from({ length: OUTLINE_BINS }, (_, bin) => rowShares(bin))

/**
 * The factors (four rows of eight directions) that bring a drawing's outline nearest the returns': least squares over
 * the height bins of each direction, leaning a little on that direction's mean so that a thin row stays in line.
 */
function fitFactors(outline: ArrayLike<number>, measured: Float32Array): Float32Array {
  const factors = new Float32Array(N * SECTORS)
  for (let k = 0; k < SECTORS; k++) {
    const A = new Float64Array(N * N)
    const y = new Float64Array(N)
    let along = 0
    let square = 0
    for (let bin = 0; bin < OUTLINE_BINS; bin++) {
      const drawn = outline[bin]
      const wanted = measured[bin * SECTORS + k]
      along += drawn * wanted
      square += drawn * drawn
      for (let i = 0; i < N; i++) {
        y[i] += SHARES[bin][i] * drawn * wanted
        for (let j = 0; j < N; j++) A[i * N + j] += SHARES[bin][i] * SHARES[bin][j] * drawn * drawn
      }
    }
    const mean = square ? along / square : 1
    for (let i = 0; i < N; i++) {
      // By the row's own weight, so that the thin tip is not held to the mean of the wide crown below it.
      const lean = 0.05 * A[i * N + i] + 0.002 * square
      A[i * N + i] += lean
      y[i] += lean * mean
    }
    // Relaxation: the rows overlap little, so twenty rounds settle it.
    const f = new Array<number>(N).fill(mean)
    for (let round = 0; round < 20; round++)
      for (let i = 0; i < N; i++) {
        let rest = y[i]
        for (let j = 0; j < N; j++) if (j !== i) rest -= A[i * N + j] * f[j]
        if (A[i * N + i]) f[i] = Math.max(SMALLEST, Math.min(LARGEST[i], rest / A[i * N + i]))
      }
    for (let i = 0; i < N; i++) factors[i * SECTORS + k] = f[i]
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
    let best: { drawn: Drawn; factors: Float32Array } | null = null
    let score = 0
    for (const drawn of Object.keys(DRAWN_OUTLINES) as Drawn[]) {
      const outline = DRAWN_OUTLINES[drawn].map((r) => (r / 1000) * width)
      const factors = fitFactors(outline, measured)
      const overlap = outlineOverlap(movedOutline(outline, factors), measured)
      if (overlap > score) {
        score = overlap
        best = { drawn, factors }
      }
    }
    if (!best) return null
    // An engine multiplies a direction's reach by its row's factor, and takes neither above 6.
    const { drawn, factors } = best
    const like = TREEGEN_LIKE[drawn]
    const reach = Float32Array.from(
      { length: SECTORS },
      (_, k) => ROWS.reduce((sum, _, row) => sum + factors[row * SECTORS + k], 0) / N,
    )
    const branches = factors.map((f, i) => f / reach[i & 7])
    return {
      species: like ?? (drawn as PackageSpeciesId),
      ...(like && { drawing: drawn }),
      shape: { reach, branches: branches.slice(0, 24), tip: branches.slice(24), samples: own[t].length },
    }
  })
}
