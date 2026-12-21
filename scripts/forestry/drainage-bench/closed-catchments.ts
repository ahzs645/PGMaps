/**
 * Does a crossing's catchment on 1 m LiDAR beat the regional DEM's where the LiDAR holds all of it?
 * For each confidently located PSCIS closed-bottom culvert on one LidarBC tile, the tile is routed
 * with the road fill cut at the culvert (as `field-truth.ts` does: the natural ground a new road
 * would cross), the culvert is snapped to the largest flow within each of `SNAPS_M`, and its
 * catchment is walked upstream. `closed` says it never reached the tile's edge or a cell without
 * ground: the tile then holds the whole catchment, as the road designer's drainage grid would.
 *
 *   node --import tsx scripts/forestry/drainage-bench/closed-catchments.ts <tile dir> <pscis.geojson> [--burn]
 *
 * Prints one JSON line: `{ tile, cellM, culverts: [{ id, snaps: [{ snapM, areaHa, closed, movedM }],
 * streams: [{ minHa, areaHa, closed, movedM }] }] }`.
 * The tile folder comes from `fetch-inputs.ts` and belongs outside the repository (road lines are
 * tenure records). Request only the PSCIS fields read here.
 */
import { readFile } from 'node:fs/promises'
import {
  conditionDrainageSurface,
  downstreamCells,
  flowAccumulation,
} from '../../../src/pages/dev-forestry-roads/hydrology'
import { D8_COL, D8_ROW } from '../../../src/pages/dev-forestry-roads/surfaceGrid'
import { burnStreamsAtRoads, readTile } from './inputs'
import { tiffToGrid } from './whitebox'
import { cellOf } from './water-lib'

/** Snap radii, m: the designer's pour-point default (25), a tight one and the regional run's (45). */
const SNAPS_M = [10, 25, 45]
/**
 * The nearest 1 m stream instead of the largest flow: the closest cell draining at least each of
 * these areas within `STREAM_REACH_M`, as a modelled flow line crossing the road sits on one.
 */
const STREAMS_HA = [0.25, 1, 4],
  STREAM_REACH_M = 45
/** Road cells this close to a culvert drop to the lowest ground off the road within `CUT_REACH_M`. */
const CUT_M = 10,
  CUT_REACH_M = 20

type Feature = { geometry: { coordinates: number[] } | null; properties: Record<string, string | number | null> }
const [dir, pscisFile] = process.argv.slice(2)
/**
 * `--burn`: first lower every mapped road where a mapped stream crosses it (Whitebox's
 * `burn_streams_at_roads`, 25 m), so no embankment the LiDAR sees as a dam cuts a catchment off.
 */
const burn = process.argv.includes('--burn')
const tile = await readTile(dir)
if (burn)
  tile.dem.values = (
    await tiffToGrid(
      (await burnStreamsAtRoads(tile, new Uint8Array(await readFile(`${dir}/dem.tif`)), 25)).files['o.tif'],
    )
  ).values
const g = tile.dem
const { width: w, height: h, cellM } = g
const inside = (x: number, y: number, margin: number) =>
  x >= g.origin[0] + margin &&
  x <= g.origin[0] + (w - 1) * cellM - margin &&
  y <= g.origin[1] - margin &&
  y >= g.origin[1] - (h - 1) * cellM + margin
const culverts = (JSON.parse(await readFile(pscisFile, 'utf8')) as { features: Feature[] }).features.filter((f) => {
  const p = f.properties
  if (!f.geometry || p.CROSSING_TYPE_CODE !== 'CBS' || p.LOCATION_CONFIDENCE_IND !== 'Y') return false
  const pt = tile.toGrid([f.geometry.coordinates[0], f.geometry.coordinates[1]])
  return inside(pt[0], pt[1], 100)
})

function disc(x: number, y: number, radiusM: number): number[] {
  const i = cellOf(g, x, y)
  if (i < 0) return []
  const r0 = Math.floor(i / w),
    c0 = i % w,
    rc = Math.round(radiusM / cellM),
    out: number[] = []
  for (let dr = -rc; dr <= rc; dr++)
    for (let dc = -rc; dc <= rc; dc++) {
      const r = r0 + dr,
        c = c0 + dc
      if (dr * dr + dc * dc <= rc * rc && r >= 0 && c >= 0 && r < h && c < w) out.push(r * w + c)
    }
  return out
}

const values = Float64Array.from(g.values)
for (const f of culverts) {
  const [x, y] = tile.toGrid([f.geometry!.coordinates[0], f.geometry!.coordinates[1]])
  let low = Infinity
  for (const j of disc(x, y, CUT_REACH_M))
    if (!tile.roadMask[j] && Number.isFinite(g.values[j])) low = Math.min(low, g.values[j])
  if (Number.isFinite(low)) for (const j of disc(x, y, CUT_M)) if (tile.roadMask[j] && values[j] > low) values[j] = low
}
const cut = { ...g, values }
const conditioned = conditionDrainageSurface(cut)
const next = downstreamCells(conditioned.directions, cut)
const acc = flowAccumulation(conditioned.directions, cut, next)
const mark = new Uint8Array(w * h)
const queue = new Int32Array(w * h)

/** The cells draining through `outlet`, and whether any of them borders the tile's edge or no ground. */
function catchment(outlet: number) {
  let head = 0,
    tail = 1,
    open = false
  queue[0] = outlet
  mark[outlet] = 1
  while (head < tail) {
    const i = queue[head++],
      r = Math.floor(i / w),
      c = i - r * w
    for (let k = 0; k < 8; k++) {
      const rr = r + D8_ROW[k],
        cc = c + D8_COL[k]
      if (rr < 0 || cc < 0 || rr >= h || cc >= w) {
        open = true
        continue
      }
      const j = rr * w + cc
      if (!Number.isFinite(values[j])) {
        open = true
        continue
      }
      if (!mark[j] && next[j] === i) {
        mark[j] = 1
        queue[tail++] = j
      }
    }
  }
  for (let q = 0; q < tail; q++) mark[queue[q]] = 0
  return { areaHa: (tail * cellM * cellM) / 1e4, closed: !open }
}

const out = culverts.map((f) => {
  const [x, y] = tile.toGrid([f.geometry!.coordinates[0], f.geometry!.coordinates[1]])
  const snaps = SNAPS_M.map((snapM) => {
    const best = disc(x, y, snapM).reduce(
      (b, j) => (Number.isFinite(values[j]) && (b < 0 || acc[j] > acc[b]) ? j : b),
      -1,
    )
    if (best < 0) return { snapM, areaHa: null, closed: false, movedM: null }
    const bx = g.origin[0] + (best % w) * cellM,
      by = g.origin[1] - Math.floor(best / w) * cellM
    return { snapM, ...catchment(best), movedM: Math.round(Math.hypot(bx - x, by - y) * 10) / 10 }
  })
  const streams = STREAMS_HA.map((minHa) => {
    let best = -1,
      bestD = Infinity
    for (const j of disc(x, y, STREAM_REACH_M)) {
      if (!Number.isFinite(values[j]) || acc[j] < minHa * 1e4) continue
      const d = Math.hypot(g.origin[0] + (j % w) * cellM - x, g.origin[1] - Math.floor(j / w) * cellM - y)
      if (d < bestD) {
        best = j
        bestD = d
      }
    }
    if (best < 0) return { minHa, areaHa: null, closed: false, movedM: null }
    return { minHa, ...catchment(best), movedM: Math.round(bestD * 10) / 10 }
  })
  return { id: f.properties.STREAM_CROSSING_ID, snaps, streams }
})
console.log(JSON.stringify({ tile: tile.name, cellM, burn, culverts: out }))
