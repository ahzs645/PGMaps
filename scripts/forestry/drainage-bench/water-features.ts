/**
 * Water-feature bench: what 1 m LiDAR can say about streams, wet ground and road crossings beyond
 * the road designer's single 1 ha D8 network, measured against what is mapped.
 *
 *   node --import tsx scripts/forestry/drainage-bench/water-features.ts <inputs dir> <out dir> \
 *     [--tiles a,b] [--mc 16] [--sigma 0.1] [--png]
 *
 * Inputs: tile folders from `fetch-inputs.ts` and `fetch-water.ts`. Per tile it measures
 *
 * 1. Stream networks at 0.25–8 ha against FWA streams: density, how much of FWA a network finds
 *    within 10/20/30 m, how far FWA lies from the LiDAR channel, how much predicted length FWA lacks.
 * 2. Incision (the cell below the mean of its 21 × 21 m window) and filled depressions along the
 *    predicted network: which extra lines sit in valleys and which cross flats and ponds.
 * 3. A DEM-error probability (Lessard et al. 2024): the 1 ha network over `--mc` copies of the DEM
 *    with correlated error of `--sigma` m.
 * 4. Wet ground: depth to water (1 and 4 ha networks), height above the nearest drainage, TWI (D8
 *    and FD8 at 1 m, D8 at 16 m) and fill depth, scored against FWA wetland polygons.
 * 5. Along mapped roads: predicted crossings against FWA crossings and PSCIS field assessments,
 *    with and without Whitebox's burn at mapped crossings; wet road length; the gradient above each
 *    predicted crossing (the 20 % fish-stream default).
 *
 * FWA is 1:20,000 TRIM-derived mapping, not field truth: its streams are a floor on what exists
 * and its wetlands are coarse outlines. Nothing here is part of the app.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import {
  conditionDrainageSurface,
  downstreamCells,
  flowAccumulation,
} from '../../../src/pages/dev-forestry-roads/hydrology'
import type { SurfaceGrid } from '../../../src/pages/dev-forestry-roads/surfaceGrid'
import { burnStreamsAtRoads, readTile, type Tile } from './inputs'
import { hillshade, writeMap, type Layer } from './render'
import { gridToTiff, tiffToGrid, tool } from './whitebox'
import {
  boxMean,
  cellOf,
  confusion,
  correlatedNoise,
  depthToWater,
  distanceTo,
  heightAboveDrainage,
  hornSlope,
  random,
  rasteriseLines,
  rasterisePolygons,
  rocAuc,
  samplePoints,
  type XY,
} from './water-lib'

const argv = process.argv.slice(2)
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const [inputs, out] = argv
const { readdir } = await import('node:fs/promises')
const tiles = flag('tiles')?.split(',') ?? (await readdir(inputs)).sort()
const MC_RUNS = Number(flag('mc') ?? 16)
const SIGMA_M = Number(flag('sigma') ?? 0.1)
const PNG = argv.includes('--png')
const THRESHOLDS_HA = [0.25, 0.5, 1, 2, 4, 8]
/** Evaluation stays this far inside the tile: catchments crossing the edge are truncated. */
const EDGE_M = 100
const round = (v: number, d = 3) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null)
const log = (...a: unknown[]) => console.error(...a)
const timer = () => {
  const t = performance.now()
  return () => round((performance.now() - t) / 1000, 2)!
}
const quantile = (values: number[], q: number) => {
  if (!values.length) return NaN
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}

type Geo = {
  features: { geometry: { type: string; coordinates: unknown } | null; properties?: Record<string, unknown> }[]
}
async function geo(dir: string, name: string): Promise<Geo> {
  const file = path.join(dir, `${name}.geojson`)
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as Geo) : { features: [] }
}
function polygonsOf(g: Geo, toGrid: Tile['toGrid']): XY[][][] {
  const out: XY[][][] = []
  for (const f of g.features) {
    if (!f.geometry) continue
    const polys =
      f.geometry.type === 'Polygon'
        ? [f.geometry.coordinates as number[][][]]
        : f.geometry.type === 'MultiPolygon'
          ? (f.geometry.coordinates as number[][][][])
          : []
    for (const p of polys) out.push(p.map((ring) => ring.map((c) => toGrid([c[0], c[1]]))))
  }
  return out
}

/** Length in metres of the cells where `on` holds and `use` is set, each counted by its D8 step. */
function networkLength(on: (i: number) => boolean, dirs: Int8Array, use: Uint8Array, cellM: number) {
  let m = 0
  for (let i = 0; i < dirs.length; i++)
    if (use[i] && on(i) && dirs[i] >= 0) m += dirs[i] & 1 ? cellM * Math.SQRT2 : cellM
  return m
}

interface Routing {
  dirs: Int8Array
  next: Int32Array
  acc: Float64Array
  depth: Float64Array
}
function route(grid: SurfaceGrid): Routing {
  const c = conditionDrainageSurface(grid)
  const next = downstreamCells(c.directions, grid)
  return { dirs: c.directions, next, acc: flowAccumulation(c.directions, grid, next), depth: c.depth }
}

/** Cell `steps` D8 steps along the flow (downstream) or up the largest branch (upstream). */
function walk(r: Routing, w: number, h: number, cell: number, steps: number, downstream: boolean) {
  let i = cell
  for (let s = 0; s < steps; s++) {
    if (downstream) {
      if (r.next[i] < 0) return i
      i = r.next[i]
      continue
    }
    const row = (i / w) | 0,
      col = i - row * w
    let up = -1
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = row + dr,
          cc = col + dc
        if ((!dr && !dc) || rr < 0 || cc < 0 || rr >= h || cc >= w) continue
        const j = rr * w + cc
        if (r.next[j] === i && (up < 0 || r.acc[j] > r.acc[up])) up = j
      }
    if (up < 0) return i
    i = up
  }
  return i
}

/**
 * Crossings of a stream mask along the roads: runs of road samples within a cell of a stream cell,
 * kept only where the flow line is at least `clearM` from every road centreline `spanCells` steps
 * up and down from the crossing, so a line running in a ditch beside the road is not a crossing.
 */
function roadCrossings(
  tile: Tile,
  isStream: (i: number) => boolean,
  r: Routing,
  use: Uint8Array,
  toRoad: Float64Array,
  clearM = 10,
  spanCells = 25,
) {
  const acc = r.acc
  const grid = tile.dem,
    w = grid.width
  const found: { x: number; y: number; cell: number; areaHa: number }[] = []
  for (const road of tile.roads) {
    const pts = samplePoints([road as XY[]], 1)
    let best = -1,
      bestAcc = 0,
      bestXY: XY = [0, 0],
      inRun = false
    const close = () => {
      if (inRun && best >= 0 && use[best]) found.push({ x: bestXY[0], y: bestXY[1], cell: best, areaHa: bestAcc / 1e4 })
      inRun = false
      best = -1
      bestAcc = 0
    }
    for (const [x, y] of pts) {
      const i = cellOf(grid, x, y)
      if (i < 0) {
        close()
        continue
      }
      let hit = -1
      const r = (i / w) | 0,
        c = i - r * w
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr,
            cc = c + dc
          if (rr < 0 || cc < 0 || rr >= grid.height || cc >= w) continue
          const j = rr * w + cc
          if (isStream(j) && (hit < 0 || acc[j] > acc[hit])) hit = j
        }
      if (hit >= 0) {
        inRun = true
        if (acc[hit] > bestAcc) {
          bestAcc = acc[hit]
          best = hit
          bestXY = [x, y]
        }
      } else close()
    }
    close()
  }
  // FTEN and DRA often draw the same road twice, and a road's run can split: one crossing per 25 m.
  found.sort((a, b) => b.areaHa - a.areaHa)
  const kept: typeof found = []
  for (const f of found) if (!kept.some((k) => Math.hypot(k.x - f.x, k.y - f.y) < 25)) kept.push(f)
  return kept.filter(
    (f) =>
      toRoad[walk(r, grid.width, grid.height, f.cell, spanCells, true)] >= clearM &&
      toRoad[walk(r, grid.width, grid.height, f.cell, spanCells, false)] >= clearM,
  )
}

/**
 * Gradient of the channel above a crossing: from `startM` to `startM + spanM` up the largest
 * upstream branch, over the surveyed ground (outside the road prism). Null when the channel's
 * head is closer.
 */
function upstreamGradient(tile: Tile, r: Routing, cell: number, startM = 20, spanM = 100) {
  const grid = tile.dem,
    w = grid.width,
    z = grid.values
  let i = cell,
    dist = 0,
    zStart = NaN,
    dStart = 0
  for (;;) {
    const row = (i / w) | 0,
      col = i - row * w
    let up = -1
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue
        const rr = row + dr,
          cc = col + dc
        if (rr < 0 || cc < 0 || rr >= grid.height || cc >= w) continue
        const j = rr * w + cc
        if (r.next[j] === i && (up < 0 || r.acc[j] > r.acc[up])) up = j
      }
    if (up < 0) return null
    dist += r.dirs[up] & 1 ? grid.cellM * Math.SQRT2 : grid.cellM
    i = up
    if (Number.isNaN(zStart) && dist >= startM) {
      zStart = z[i]
      dStart = dist
    }
    if (!Number.isNaN(zStart) && dist - dStart >= spanM) return (z[i] - zStart) / (dist - dStart)
  }
}

const results: Record<string, unknown> = {}
await mkdir(out, { recursive: true })
for (const name of tiles) {
  const dir = path.join(inputs, name)
  if (!existsSync(path.join(dir, 'dem.tif'))) continue
  log(name)
  const tile = await readTile(dir)
  const grid = tile.dem,
    { width: w, height: h, cellM } = grid,
    n = w * h,
    z = grid.values
  const times: Record<string, number> = {}

  // Masks: water polygons, the evaluation area.
  const wetland = rasterisePolygons(grid, polygonsOf(await geo(dir, 'wetlands'), tile.toGrid))
  const openWater = rasterisePolygons(grid, [
    ...polygonsOf(await geo(dir, 'lakes'), tile.toGrid),
    ...polygonsOf(await geo(dir, 'rivers'), tile.toGrid),
  ])
  const edge = Math.round(EDGE_M / cellM)
  const use = new Uint8Array(n)
  for (let r = edge; r < h - edge; r++)
    for (let c = edge; c < w - edge; c++) {
      const i = r * w + c
      if (Number.isFinite(z[i]) && !openWater[i]) use[i] = 1
    }
  const areaKm2 = use.reduce((s, v) => s + v, 0) * cellM * cellM * 1e-6
  const fwaLines = tile.streams.map((s) => s.line as XY[])
  const fwaPoints = samplePoints(fwaLines, 2).filter(([x, y]) => {
    const i = cellOf(grid, x, y)
    return i >= 0 && use[i]
  })
  const fwaKm = (fwaPoints.length * 2) / 1000
  const fwaMask = rasteriseLines(grid, fwaLines)
  const toFwa = distanceTo(fwaMask, w, h, cellM)

  // 1. Networks by threshold.
  let t = timer()
  const base = route(grid)
  times.route = t()
  const networks = THRESHOLDS_HA.map((ha) => {
    const m2 = ha * 1e4
    const on = (i: number) => base.acc[i] >= m2
    const mask = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (on(i)) mask[i] = 1
    const toNet = distanceTo(mask, w, h, cellM)
    const d = fwaPoints.map(([x, y]) => toNet[cellOf(grid, x, y)])
    const km = networkLength(on, base.dirs, use, cellM) / 1000
    const nearFwaKm = networkLength((i) => on(i) && toFwa[i] <= 20, base.dirs, use, cellM) / 1000
    return {
      ha,
      km: round(km, 2),
      densityKmPerKm2: round(km / areaKm2, 2),
      fwaFoundWithin10m: round(d.filter((v) => v <= 10).length / (d.length || 1)),
      fwaFoundWithin20m: round(d.filter((v) => v <= 20).length / (d.length || 1)),
      fwaFoundWithin30m: round(d.filter((v) => v <= 30).length / (d.length || 1)),
      shareOfLengthNearFwa: round(nearFwaKm / (km || 1)),
      fwaOffsetMedianM: round(
        quantile(
          d.filter((v) => v <= 60),
          0.5,
        ),
        1,
      ),
      fwaOffsetP90M: round(
        quantile(
          d.filter((v) => v <= 60),
          0.9,
        ),
        1,
      ),
    }
  })

  // 2. Incision and ponds along the 1 ha network.
  t = timer()
  const mean21 = boxMean(grid, 10)
  const mean101 = boxMean(grid, 50)
  // In a valley: 0.25 m below the mean of the 21 m window, or 0.5 m below the 101 m window's.
  const incision = new Uint8Array(n)
  for (let i = 0; i < n; i++) incision[i] = mean21[i] - z[i] >= 0.25 || mean101[i] - z[i] >= 0.5 ? 1 : 0
  times.incision = t()
  const oneHa = (i: number) => base.acc[i] >= 1e4
  const along = (where: (i: number) => boolean) => {
    let all = 0,
      valley = 0,
      pond = 0
    for (let i = 0; i < n; i++) {
      if (!use[i] || !oneHa(i) || !where(i)) continue
      all++
      if (incision[i]) valley++
      if (base.depth[i] > 0.05) pond++
    }
    return {
      km: round((all * cellM) / 1000, 2),
      inValley: round(valley / (all || 1)),
      inFilledPond: round(pond / (all || 1)),
    }
  }
  const incisionStats = {
    nearFwa: along((i) => toFwa[i] <= 20),
    awayFromFwa: along((i) => toFwa[i] > 40),
    awayFromFwaUphill: along((i) => toFwa[i] > 40 && base.depth[i] <= 0.05),
  }

  // 3. DEM-error probability of the 1 ha network: the share of perturbed runs with a 1 ha stream
  // within `MC_TOLERANCE_M` of each cell, so a channel that moves by a cell still agrees.
  t = timer()
  const hits = new Uint16Array(n)
  const rand = random(20261216)
  const MC_TOLERANCE_M = 2
  for (let k = 0; k < MC_RUNS; k++) {
    const noise = correlatedNoise(w, h, SIGMA_M, 2, rand)
    const values = new Float64Array(n)
    for (let i = 0; i < n; i++) values[i] = z[i] + noise[i]
    const r = route({ ...grid, values })
    const mask = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (r.acc[i] >= 1e4) mask[i] = 1
    const d = distanceTo(mask, w, h, cellM)
    for (let i = 0; i < n; i++) if (d[i] <= MC_TOLERANCE_M) hits[i]++
  }
  times.monteCarlo = t()
  const prob = (i: number) => hits[i] / MC_RUNS
  const recallOf = (on: (i: number) => boolean) => {
    const mask = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (on(i)) mask[i] = 1
    const d = distanceTo(mask, w, h, cellM)
    return round(fwaPoints.filter(([x, y]) => d[cellOf(grid, x, y)] <= 20).length / (fwaPoints.length || 1))
  }
  const singleKm = networkLength(oneHa, base.dirs, use, cellM) / 1000
  const shareAt = (p: number, where: (i: number) => boolean = () => true) => {
    let all = 0,
      ok = 0
    for (let i = 0; i < n; i++)
      if (use[i] && oneHa(i) && where(i)) {
        all++
        if (prob(i) >= p) ok++
      }
    return round(ok / (all || 1))
  }
  const monteCarlo = {
    runs: MC_RUNS,
    sigmaM: SIGMA_M,
    toleranceM: MC_TOLERANCE_M,
    secondsPerRun: round(times.monteCarlo / MC_RUNS, 2),
    singleRunKm: round(singleKm, 2),
    shareOfNetworkAtP50: shareAt(0.5),
    shareOfNetworkAtP90: shareAt(0.9),
    inValleyAtP50: shareAt(0.5, (i) => incision[i] === 1),
    offValleyAtP50: shareAt(0.5, (i) => incision[i] === 0),
    inFilledPondAtP50: shareAt(0.5, (i) => base.depth[i] > 0.05),
    nearFwaAtP50: shareAt(0.5, (i) => toFwa[i] <= 20),
    awayFromFwaAtP50: shareAt(0.5, (i) => toFwa[i] > 40),
    fwaFoundWithin20m: { singleRun: networks[2].fwaFoundWithin20m, p50: recallOf((i) => oneHa(i) && prob(i) >= 0.5) },
  }

  // 4. Wet ground.
  t = timer()
  const slope = hornSlope(grid)
  const sourceOf = (ha: number) => {
    const s = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (base.acc[i] >= ha * 1e4 || openWater[i]) s[i] = 1
    return s
  }
  const src1 = sourceOf(1),
    src4 = sourceOf(4)
  const dtw1 = depthToWater(grid, slope, src1)
  times.depthToWater = t()
  const dtw4 = depthToWater(grid, slope, src4)
  t = timer()
  const hand1 = heightAboveDrainage(z, base.next, src1)
  times.heightAboveDrainage = t()
  const twiD8 = new Float64Array(n)
  for (let i = 0; i < n; i++) twiD8[i] = Math.log(base.acc[i] / cellM / Math.max(slope[i], 0.001))
  t = timer()
  const filledTiff = await gridToTiff({ ...grid, values: conditionDrainageSurface(grid).surface.values }, tile.epsg)
  const fd8 = await tool('fd8_flow_accum', ['--dem=/work/s.tif', '--output=/work/f.tif', '--out_type=sca'], {
    's.tif': filledTiff,
  })
  const sca = (await tiffToGrid(fd8.files['f.tif'])).values
  const twiFd8 = new Float64Array(n)
  for (let i = 0; i < n; i++) twiFd8[i] = Math.log(sca[i] / Math.max(slope[i], 0.001))
  times.twiFd8 = t()
  // TWI on 16 m cells (block means), each 1 m cell taking its block's value.
  const B = 16,
    w16 = Math.floor(w / B),
    h16 = Math.floor(h / B)
  const v16 = new Float64Array(w16 * h16)
  for (let r = 0; r < h16; r++)
    for (let c = 0; c < w16; c++) {
      let s = 0,
        k = 0
      for (let rr = 0; rr < B; rr++)
        for (let cc = 0; cc < B; cc++) {
          const v = z[(r * B + rr) * w + c * B + cc]
          if (Number.isFinite(v)) {
            s += v
            k++
          }
        }
      v16[r * w16 + c] = k > (B * B) / 2 ? s / k : NaN
    }
  const g16: SurfaceGrid = {
    origin: [grid.origin[0] + (B - 1) / 2, grid.origin[1] - (B - 1) / 2],
    cellM: B,
    width: w16,
    height: h16,
    values: v16,
  }
  const r16 = route(g16),
    s16 = hornSlope(g16)
  const twi16 = new Float64Array(n).fill(NaN)
  for (let r = 0; r < h16 * B; r++)
    for (let c = 0; c < w16 * B; c++) {
      const k = ((r / B) | 0) * w16 + ((c / B) | 0)
      twi16[r * w + c] = Math.log(r16.acc[k] / B / Math.max(s16[k], 0.001))
    }
  const wetlandHa = wetland.reduce((s, v, i) => s + (use[i] ? v : 0), 0) * cellM * cellM * 1e-4
  const neg = (a: Float64Array) => a.map((v) => -v)
  const wet =
    wetlandHa >= 2
      ? {
          wetlandHa: round(wetlandHa, 1),
          wetlandShare: round((wetlandHa * 1e-2) / areaKm2),
          auc: {
            depthToWater1ha: round(rocAuc(neg(dtw1), wetland, use)),
            depthToWater4ha: round(rocAuc(neg(dtw4), wetland, use)),
            heightAboveDrainage1ha: round(rocAuc(neg(hand1), wetland, use)),
            twiD8_1m: round(rocAuc(twiD8, wetland, use)),
            twiFd8_1m: round(rocAuc(twiFd8, wetland, use)),
            twiD8_16m: round(rocAuc(twi16, wetland, use)),
            fillDepth: round(rocAuc(base.depth, wetland, use)),
          },
          at: {
            depthToWater1haUnder1m: confusion((i) => dtw1[i] < 1, wetland, use),
            depthToWater1haUnder0_5m: confusion((i) => dtw1[i] < 0.5, wetland, use),
            depthToWater4haUnder1m: confusion((i) => dtw4[i] < 1, wetland, use),
            heightAboveDrainageUnder0_5m: confusion((i) => hand1[i] < 0.5, wetland, use),
          },
        }
      : { wetlandHa: round(wetlandHa, 1), note: 'under 2 ha of mapped wetland inside the evaluation area: not scored' }
  let landCells = 0,
    wet1 = 0,
    wet05 = 0
  for (let i = 0; i < n; i++)
    if (use[i]) {
      landCells++
      if (dtw1[i] < 1) wet1++
      if (dtw1[i] < 0.5) wet05++
    }
  const wetShare = { depthToWater1haUnder1m: round(wet1 / landCells), under0_5m: round(wet05 / landCells) }

  // 5. Roads.
  const roadCell = new Uint8Array(n)
  for (const [x, y] of samplePoints(tile.roads as XY[][], 1)) {
    const i = cellOf(grid, x, y)
    if (i >= 0 && use[i]) roadCell[i] = 1
  }
  const allRoadCells = rasteriseLines(grid, tile.roads as XY[][])
  const toRoad = distanceTo(allRoadCells, w, h, cellM)
  const roadKm = roadCell.reduce((s, v) => s + v, 0) / 1000 // ~1 m per centreline cell
  let roadWet1 = 0,
    roadWet05 = 0,
    roadInWetland = 0,
    roadAll = 0
  for (let i = 0; i < n; i++)
    if (roadCell[i]) {
      roadAll++
      if (dtw1[i] < 1) roadWet1++
      if (dtw1[i] < 0.5) roadWet05++
      if (wetland[i]) roadInWetland++
    }
  const fwaCrossings = tile.crossings.filter((c) => {
    const i = cellOf(grid, c.x, c.y)
    return i >= 0 && use[i]
  })
  const pscis = (await geo(dir, 'pscis')).features
    .filter((f) => f.geometry?.type === 'Point')
    .map((f) => tile.toGrid((f.geometry!.coordinates as number[]).slice(0, 2) as XY))
    .filter(([x, y]) => {
      const i = cellOf(grid, x, y)
      return i >= 0 && use[i]
    })
  t = timer()
  const tiff = await gridToTiff(grid, tile.epsg)
  const burnedRun = await burnStreamsAtRoads(tile, tiff, 25)
  const burned = route({ ...grid, values: (await tiffToGrid(burnedRun.files['o.tif'])).values })
  times.burnAndRoute = t()
  const crossingRows = [
    ...[0.5, 1, 2, 4].map((ha) => ({ surface: 'fill', ha, r: base })),
    { surface: 'burn', ha: 1, r: burned },
  ].map(({ surface, ha, r }) => {
    const found = roadCrossings(tile, (i) => r.acc[i] >= ha * 1e4, r, use, toRoad)
    const near = (pts: XY[], m: number) =>
      pts.filter(([x, y]) => found.some((f) => Math.hypot(f.x - x, f.y - y) <= m)).length
    const onFwa = found.filter((f) => fwaCrossings.some((c) => Math.hypot(c.x - f.x, c.y - f.y) <= 30)).length
    const grads = ha === 1 ? found.map((f) => upstreamGradient(tile, r, f.cell)) : []
    const measured = grads.filter((g): g is number => g !== null)
    return {
      surface,
      ha,
      crossings: found.length,
      perKm: round(found.length / (roadKm || 1), 2),
      fwaCrossingsFound: `${near(
        fwaCrossings.map((c) => [c.x, c.y] as XY),
        30,
      )} of ${fwaCrossings.length}`,
      pscisFound: `${near(pscis, 30)} of ${pscis.length}`,
      onAnFwaCrossing: onFwa,
      ...(ha === 1
        ? {
            upstreamGradient: {
              measured: measured.length,
              headWithin120m: grads.length - measured.length,
              under20pc: measured.filter((g) => g < 0.2).length,
              medianPc: round(100 * quantile(measured, 0.5), 1),
            },
          }
        : {}),
    }
  })
  const roads = {
    roadKm: round(roadKm, 2),
    fwaCrossings: fwaCrossings.length,
    fwaCrossingsPerKm: round(fwaCrossings.length / (roadKm || 1), 2),
    pscisAssessments: pscis.length,
    crossings: crossingRows,
    wetRoadShare: {
      depthToWater1haUnder1m: round(roadWet1 / (roadAll || 1)),
      under0_5m: round(roadWet05 / (roadAll || 1)),
      inFwaWetland: round(roadInWetland / (roadAll || 1)),
    },
  }

  let lo = Infinity,
    hi = -Infinity,
    sl = 0,
    sn = 0
  for (let i = 0; i < n; i++)
    if (use[i]) {
      lo = Math.min(lo, z[i])
      hi = Math.max(hi, z[i])
      if (Number.isFinite(slope[i])) {
        sl += slope[i]
        sn++
      }
    }
  results[name] = {
    cells: n,
    areaKm2: round(areaKm2, 2),
    reliefM: round(hi - lo, 0),
    meanSlopePc: round((100 * sl) / sn, 1),
    fwaKm: round(fwaKm, 2),
    fwaDensityKmPerKm2: round(fwaKm / areaKm2, 2),
    networks,
    incision: incisionStats,
    monteCarlo,
    wet,
    wetShare,
    roads,
    seconds: times,
  }
  log(JSON.stringify(results[name]))

  if (PNG) {
    const shade = hillshade(grid)
    const fwaThick = distanceTo(fwaMask, w, h, cellM)
    const streamLayers: Layer[] = [
      { mask: (i) => base.acc[i] >= 0.25e4, color: [150, 210, 255] },
      { mask: (i) => base.acc[i] >= 1e4, color: [30, 110, 255] },
      { mask: (i) => base.acc[i] >= 4e4, color: [0, 30, 140] },
      { mask: (i) => fwaThick[i] <= 1.5, color: [230, 30, 30], alpha: 0.8 },
      { mask: (i) => openWater[i] === 1, color: [20, 40, 120], alpha: 0.6 },
    ]
    await writeMap(path.join(out, `${name}-streams.png`), grid, shade, streamLayers)
    const wetEdge = (i: number) => {
      if (!wetland[i]) return false
      const r = (i / w) | 0,
        c = i - r * w
      return (
        r === 0 ||
        c === 0 ||
        r === h - 1 ||
        c === w - 1 ||
        !wetland[i - 1] ||
        !wetland[i + 1] ||
        !wetland[i - w] ||
        !wetland[i + w]
      )
    }
    await writeMap(path.join(out, `${name}-wet.png`), grid, shade, [
      { mask: (i) => dtw1[i] < 1 && dtw1[i] >= 0.5, color: [120, 220, 230], alpha: 0.55 },
      { mask: (i) => dtw1[i] < 0.5, color: [0, 120, 230], alpha: 0.65 },
      { mask: (i) => openWater[i] === 1, color: [20, 40, 120], alpha: 0.8 },
      { mask: (i) => base.acc[i] >= 1e4, color: [0, 30, 140] },
      { mask: wetEdge, color: [230, 0, 200] },
      { mask: (i) => roadCell[i] === 1, color: [250, 200, 0] },
    ])
    await writeMap(path.join(out, `${name}-probability.png`), grid, shade, [
      { mask: (i) => oneHa(i) && prob(i) < 0.5, color: [255, 150, 0] },
      { mask: (i) => oneHa(i) && prob(i) >= 0.5 && prob(i) < 0.9, color: [120, 160, 255] },
      { mask: (i) => oneHa(i) && prob(i) >= 0.9, color: [0, 30, 160] },
      { mask: (i) => fwaThick[i] <= 1.5, color: [230, 30, 30], alpha: 0.7 },
    ])
  }
}
await writeFile(path.join(out, 'water-features.json'), JSON.stringify(results, null, 1))
