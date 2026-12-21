/**
 * Topographic wetness along a proposed road: the terrain part of a wetland screen.
 *
 * TWI = ln(a / tan β) (Beven and Kirkby 1979), a = specific catchment area (D8 contributing area
 * per metre of contour, so accumulation / cellM) and β the Horn slope of the unfilled surface.
 * bcgov/wetlandmapR (Apache-2.0) feeds SAGA's wetness index, slope, curvatures, TPI, MRVBF and
 * more into a random forest trained on mapped wetlands; this is only the plain TWI, written from
 * the formula, not from SAGA (GPL) or wetlandmapR code. See docs/research/bcgov-castor-wetland.md.
 *
 * TWI depends on the cell size, so the screen scores a road by a percentile of the grid's own
 * values, not by a fixed number. A station's score is the wettest cell within the buffer, so it is
 * ranked among the same statistic taken round every cell centre (`bufferedReference`): ranked among
 * single cells, the maximum of the ~45 cells in a 15 m buffer at 4 m almost always cleared the
 * single-cell 90th percentile (71 of 129 stations on the 2024 LiDAR test road, every station on
 * noise). See docs/research/bcgov-castor-wetland.md.
 */
import { discMaxFilter, discRowHalfWidths } from './discMax'
import { MISSING, routeSurface } from './flow'
import { cellIndexAt, type Coordinate, type SurfaceGrid } from './surfaceGrid'

/** tan β floor: on flats TWI would be infinite. 0.001 is a 0.1% grade. */
export const MIN_TAN_SLOPE = 0.001

export interface WetnessGrid {
  grid: SurfaceGrid
  /** TWI per cell; NaN where the surface is missing. */
  twi: Float64Array
  /** tan β per cell before the floor; NaN where missing. */
  slope: Float64Array
  /** Specific catchment area, m²/m. */
  sca: Float64Array
}

/** Horn's 3 × 3 gradient. A missing neighbour is extrapolated linearly through the centre, a
 * missing corner from its two axial neighbours (exact on a plane); with both sides of an axis
 * missing that axis contributes nothing. */
export function hornSlope(grid: SurfaceGrid): Float64Array {
  const { width: w, height: h, values: z, cellM } = grid
  const out = new Float64Array(z.length).fill(NaN)
  const at = (r: number, c: number) => (r < 0 || c < 0 || r >= h || c >= w ? NaN : z[r * w + c])
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const z0 = z[r * w + c]
      if (!Number.isFinite(z0)) continue
      const axial = (dr: number, dc: number) => {
        const v = at(r + dr, c + dc)
        if (Number.isFinite(v)) return v
        const o = at(r - dr, c - dc)
        return Number.isFinite(o) ? 2 * z0 - o : z0
      }
      const pick = (dr: number, dc: number) => {
        const v = at(r + dr, c + dc)
        if (!dr || !dc) return axial(dr, dc)
        return Number.isFinite(v) ? v : axial(dr, 0) + axial(0, dc) - z0
      }
      const [a, b, cc, d, f, g, hh, i] = [
        pick(-1, -1),
        pick(-1, 0),
        pick(-1, 1),
        pick(0, -1),
        pick(0, 1),
        pick(1, -1),
        pick(1, 0),
        pick(1, 1),
      ]
      const dzdx = (cc + 2 * f + i - (a + 2 * d + g)) / (8 * cellM)
      const dzdy = (g + 2 * hh + i - (a + 2 * b + cc)) / (8 * cellM)
      out[r * w + c] = Math.hypot(dzdx, dzdy)
    }
  return out
}

/** TWI on a dense grid, routed with the shared conditioning (depressions filled by default). */
export function wetnessIndex(grid: SurfaceGrid): WetnessGrid {
  if (grid.tiles || grid.values.length !== grid.width * grid.height)
    throw Error('The wetness index needs a dense terrain grid.')
  const { directions, accumulation } = routeSurface(grid)
  const slope = hornSlope(grid)
  const n = grid.values.length
  const twi = new Float64Array(n).fill(NaN),
    sca = new Float64Array(n).fill(NaN)
  for (let i = 0; i < n; i++) {
    if (directions[i] === MISSING || !Number.isFinite(slope[i])) continue
    sca[i] = accumulation[i] / grid.cellM
    twi[i] = Math.log(sca[i] / Math.max(slope[i], MIN_TAN_SLOPE))
  }
  return { grid, twi, slope, sca }
}

export interface WetnessScreenOptions {
  /** Station spacing along the line, m. */
  stepM?: number
  /** Cells within this distance of a station count towards it, m. */
  bufferM?: number
  /** A station is flagged when its wettest cell ranks at or above this share of the grid's
   * buffered maxima (the wettest cell within `bufferM` of each cell centre). */
  percentile?: number
}
export interface WetnessStation {
  chainage: number
  coordinate: Coordinate
  /** Wettest cell within the buffer, or null when the buffer holds no surface. */
  maxTwi: number | null
  /** Share of the grid's buffered maxima (the same disc round each cell centre, see
   * `bufferedReference`) lower than `maxTwi`. */
  rank: number | null
  flagged: boolean
}
export interface WetStretch {
  fromChainage: number
  toChainage: number
  maxTwi: number
  rank: number
}

/**
 * The distribution a station's score is ranked in, sorted: the wettest finite TWI within `bufferM`
 * of each cell centre (`discMaxFilter`, the station's own disc test), taken at the cells with a
 * finite TWI whose whole disc lies inside the grid. A disc cut by the grid's edge holds fewer
 * cells and so a lower maximum; leaving those cells out keeps the reference a full-disc statistic.
 * A station near the edge still takes its cut disc and so ranks a little low (it errs towards not
 * flagging). Missing cells inside the grid (open water, no ground returns) are left out of every
 * disc, the station's included. A grid too small for any whole disc falls back to every finite cell.
 */
export function bufferedReference(wet: WetnessGrid, bufferM: number): Float64Array {
  const { grid, twi } = wet
  const { width: w, height: h, cellM } = grid
  const filtered = discMaxFilter(twi, w, h, cellM, bufferM)
  const rows = discRowHalfWidths(cellM, bufferM)
  const reachR = (rows.length - 1) / 2,
    reachC = Math.max(...rows)
  const pick = (whole: boolean) => {
    const out: number[] = []
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c
        if (!Number.isFinite(twi[i])) continue
        if (whole && (r < reachR || r >= h - reachR || c < reachC || c >= w - reachC)) continue
        out.push(filtered[i])
      }
    return out
  }
  let values = pick(true)
  if (!values.length) values = pick(false)
  return Float64Array.from(values).sort()
}

/** Scores stations along `line` (projected metres, the grid's CRS) and joins flagged runs. */
export function screenWetness(
  wet: WetnessGrid,
  line: readonly Coordinate[],
  { stepM = 10, bufferM = 15, percentile = 0.9 }: WetnessScreenOptions = {},
) {
  if (!(stepM > 0 && bufferM >= 0 && percentile > 0 && percentile < 1)) throw Error('Invalid screen options.')
  const { grid, twi } = wet
  const sorted = bufferedReference(wet, bufferM)
  const rankOf = (v: number) => {
    let lo = 0,
      hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid] < v) lo = mid + 1
      else hi = mid
    }
    return sorted.length ? lo / sorted.length : 0
  }
  const reach = Math.ceil(bufferM / grid.cellM)
  const stations: WetnessStation[] = []
  const visit = (x: number, y: number, chainage: number) => {
    let best = -Infinity
    for (let dr = -reach; dr <= reach; dr++)
      for (let dc = -reach; dc <= reach; dc++) {
        const cx = x + dc * grid.cellM,
          cy = y + dr * grid.cellM
        const i = cellIndexAt(grid, cx, cy)
        if (i < 0 || !Number.isFinite(twi[i])) continue
        const col = Math.round((cx - grid.origin[0]) / grid.cellM),
          row = Math.round((grid.origin[1] - cy) / grid.cellM)
        const ex = grid.origin[0] + col * grid.cellM - x,
          ey = grid.origin[1] - row * grid.cellM - y
        if (Math.hypot(ex, ey) <= bufferM + 1e-9) best = Math.max(best, twi[i])
      }
    const maxTwi = Number.isFinite(best) ? best : null
    const rank = maxTwi === null ? null : rankOf(maxTwi)
    stations.push({ chainage, coordinate: [x, y], maxTwi, rank, flagged: rank !== null && rank >= percentile })
  }
  let chainage = 0,
    nextAt = 0
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1],
      [bx, by] = line[k]
    const length = Math.hypot(bx - ax, by - ay)
    while (nextAt <= chainage + length + 1e-9) {
      const t = length ? (nextAt - chainage) / length : 0
      visit(ax + t * (bx - ax), ay + t * (by - ay), nextAt)
      nextAt += stepM
    }
    chainage += length
  }
  if (line.length === 1) visit(line[0][0], line[0][1], 0)
  else if (stations.length && chainage - stations[stations.length - 1].chainage > 1e-6) {
    const [x, y] = line[line.length - 1]
    visit(x, y, chainage)
  }
  const stretches: WetStretch[] = []
  for (let k = 0; k < stations.length; k++) {
    const s = stations[k]
    if (!s.flagged) continue
    const last = stretches[stretches.length - 1]
    if (last && stations[k - 1]?.flagged) {
      last.toChainage = s.chainage
      if (s.maxTwi! > last.maxTwi) Object.assign(last, { maxTwi: s.maxTwi!, rank: s.rank! })
    } else stretches.push({ fromChainage: s.chainage, toChainage: s.chainage, maxTwi: s.maxTwi!, rank: s.rank! })
  }
  return { stations, stretches, lengthM: chainage }
}
