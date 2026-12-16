/**
 * Score one LiDAR tile against field records the province keeps, and print one JSON line:
 *
 * - **FDIS stream sample sites** (`WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP`): a crew walked a mapped
 *   stream and recorded whether a channel was there (`VISIBLE_CHANNEL_IND`). Sites sit on the FWA
 *   line, not on the channel, so each is scored per reach: the FWA line 100 m either side of the
 *   site, and what the LiDAR shows along it.
 * - **PSCIS assessments** (`WHSE_FISH.PSCIS_ASSESSMENT_SVW`, closed-bottom culverts located with
 *   confidence): would the road designer flag a stream crossing there, and what would it suggest?
 *   Its own rules run: the drainage area at the crossing, the Rational peak at the drainage run's
 *   defaults, the smallest standard pipe that carries it, and the bankfull width read from the
 *   terrain (`readCrossingChannel`).
 *
 *   node --import tsx scripts/forestry/drainage-bench/field-truth.ts <tile dir> <fdis.geojson> <pscis.geojson>
 *
 * The tile folder comes from `fetch-inputs.ts`. Request only the fields read here: PSCIS and FDIS
 * carry stream, road, crew and company names, which the bench never needs.
 */
import { readFile } from 'node:fs/promises'
import {
  conditionDrainageSurface,
  downstreamCells,
  flowAccumulation,
  minimumDiameter,
  rationalPeakFlow,
} from '../../../src/pages/dev-forestry-roads/hydrology'
import { DEFAULT_DRAINAGE_SETTINGS } from '../../../src/pages/dev-forestry-roads/drainageRun'
import { readCrossingChannel } from '../../../src/pages/dev-forestry-roads/culverts/naturalChannel'
import type { Coordinate } from '../../../src/pages/dev-forestry-roads/types'
import { readTile, type Line } from './inputs'
import { boxMean, cellOf, distanceTo, type XY } from './water-lib'

type Feature = { geometry: { coordinates: number[] } | null; properties: Record<string, string | number | null> }
const [dir, fdisFile, pscisFile] = process.argv.slice(2)
const load = async (f: string) => (JSON.parse(await readFile(f, 'utf8')) as { features: Feature[] }).features

const tile = await readTile(dir)
const g = tile.dem
const { width: w, height: h, cellM } = g
const n = w * h
const c = conditionDrainageSurface(g)
const next = downstreamCells(c.directions, g)
const acc = flowAccumulation(c.directions, g, next)
const mean21 = boxMean(g, Math.round(10 / cellM))
const THRESHOLDS_HA = [0.25, 1, 4]
const toNet = THRESHOLDS_HA.map((ha) => {
  const m = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (acc[i] >= ha * 1e4) m[i] = 1
  return distanceTo(m, w, h, cellM)
})
/** Distance to a road centreline cell where a stream of each threshold crosses: the modelled crossings. */
const toCrossing = THRESHOLDS_HA.map((ha) => {
  const m = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (tile.roadMask[i] === 2 && acc[i] >= ha * 1e4) m[i] = 1
  return distanceTo(m, w, h, cellM)
})
const roadLine = new Uint8Array(n)
for (let i = 0; i < n; i++) if (tile.roadMask[i] === 2) roadLine[i] = 1
const toRoad = distanceTo(roadLine, w, h, cellM)

const xyOf = (i: number): XY => [g.origin[0] + (i % w) * cellM, g.origin[1] - Math.floor(i / w) * cellM]
const inside = (x: number, y: number, margin: number) =>
  x >= g.origin[0] + margin &&
  x <= g.origin[0] + (w - 1) * cellM - margin &&
  y <= g.origin[1] - margin &&
  y >= g.origin[1] - (h - 1) * cellM + margin
const terrain = {
  elevationAt(lng: number, lat: number) {
    const [x, y] = tile.toGrid([lng, lat])
    const fx = (x - g.origin[0]) / cellM,
      fy = (g.origin[1] - y) / cellM
    const c0 = Math.floor(fx),
      r0 = Math.floor(fy)
    if (c0 < 0 || r0 < 0 || c0 + 1 >= w || r0 + 1 >= h) return NaN
    const tx = fx - c0,
      ty = fy - r0,
      v = g.values
    const z00 = v[r0 * w + c0],
      z01 = v[r0 * w + c0 + 1],
      z10 = v[(r0 + 1) * w + c0],
      z11 = v[(r0 + 1) * w + c0 + 1]
    return (z00 * (1 - tx) + z01 * tx) * (1 - ty) + (z10 * (1 - tx) + z11 * tx) * ty
  },
}

/** Cells within `radiusM` of a point, in grid order. */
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
        cc = c0 + dc
      if (dr * dr + dc * dc <= rc * rc && r >= 0 && cc >= 0 && r < h && cc < w) out.push(r * w + cc)
    }
  return out
}
const largest = (cells: number[], minHa = 0) =>
  cells.reduce(
    (b, j) => (acc[j] >= minHa * 1e4 && Number.isFinite(g.values[j]) && (b < 0 || acc[j] > acc[b]) ? j : b),
    -1,
  )

/** Up the largest branch from cell `i` for `lengthM`, as lon/lat, starting at `i`. */
function upstreamLine(i: number, lengthM: number): Coordinate[] {
  const line: Coordinate[] = [tile.toLonLat(xyOf(i)) as Coordinate]
  let walked = 0,
    cur = i
  while (walked < lengthM) {
    const r = Math.floor(cur / w),
      cc = cur % w
    let best = -1
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr,
          c2 = cc + dc
        if ((dr || dc) && rr >= 0 && c2 >= 0 && rr < h && c2 < w) {
          const j = rr * w + c2
          if (next[j] === cur && (best < 0 || acc[j] > acc[best])) best = j
        }
      }
    if (best < 0) break
    walked += Math.hypot(((best % w) - cc) * cellM, (Math.floor(best / w) - r) * cellM)
    cur = best
    line.push(tile.toLonLat(xyOf(cur)) as Coordinate)
  }
  return line
}
function channelReading(streamLine: Coordinate[], crossing: Coordinate, upstreamM: number) {
  if (streamLine.length < 2) return null
  const r = readCrossingChannel({ terrain, streamLine, crossing, cellSizeM: cellM, upstreamM })?.reading
  return r
    ? { state: r.state, usable: r.usable, widthM: r.widthM, depthM: r.maxDepthM, flags: r.flags.map((f) => f.id) }
    : null
}

/** The nearest FWA line to a point: the line, the distance and how far along it the foot is. */
function nearestFwa(p: XY) {
  let best = { d: Infinity, line: null as Line | null, along: 0 }
  for (const { line } of tile.streams) {
    let walked = 0
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1],
        [bx, by] = line[k]
      const dx = bx - ax,
        dy = by - ay,
        len = Math.hypot(dx, dy)
      const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len ** 2)) : 0
      const d = Math.hypot(ax + t * dx - p[0], ay + t * dy - p[1])
      if (d < best.d) best = { d, line, along: walked + t * len }
      walked += len
    }
  }
  return best
}
function pointsAlong(line: Line, from: number, to: number, stepM: number): XY[] {
  const out: XY[] = []
  let walked = 0
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1],
      [bx, by] = line[k]
    const len = Math.hypot(bx - ax, by - ay)
    for (let s = Math.ceil(Math.max(from, walked) / stepM) * stepM; s <= Math.min(to, walked + len); s += stepM) {
      const t = len > 0 ? (s - walked) / len : 0
      out.push([ax + t * (bx - ax), ay + t * (by - ay)])
    }
    walked += len
  }
  return out
}
const round = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d

// FDIS sites, per reach.
const reaches: Record<string, unknown>[] = []
for (const f of await load(fdisFile)) {
  const p = f.properties
  if (!f.geometry || (p.VISIBLE_CHANNEL_IND !== 'Yes' && p.VISIBLE_CHANNEL_IND !== 'No')) continue
  const site = tile.toGrid([f.geometry.coordinates[0], f.geometry.coordinates[1]]) as XY
  if (!inside(site[0], site[1], 120)) continue
  const fwa = nearestFwa(site)
  const reach = fwa.line && fwa.d <= 50 ? pointsAlong(fwa.line, fwa.along - 100, fwa.along + 100, 2) : [site]
  const cover = (k: number, m: number) => {
    let hit = 0
    for (const q of reach) if (toNet[k][cellOf(g, q[0], q[1])] <= m) hit++
    return hit / reach.length
  }
  const corridor = new Set<number>()
  for (const q of reach) for (const j of disc(q[0], q[1], 30)) corridor.add(j)
  let maxAcc = 0,
    maxIncision = -Infinity
  for (const j of corridor) {
    if (!Number.isFinite(g.values[j])) continue
    maxAcc = Math.max(maxAcc, acc[j])
    if (acc[j] >= 0.25e4) maxIncision = Math.max(maxIncision, mean21[j] - g.values[j])
  }
  // The tool's bankfull reading on the LiDAR channel nearest the site.
  const at = largest(disc(site[0], site[1], 30), 0.25)
  const reading = at >= 0 ? channelReading(upstreamLine(at, 60), tile.toLonLat(xyOf(at)) as Coordinate, 10) : null
  reaches.push({
    visible: p.VISIBLE_CHANNEL_IND,
    intermittent: p.INTERMITTENT_IND,
    year: String(p.SURVEY_DATE ?? '').slice(0, 4),
    widthM: p.CHANNEL_WIDTH,
    gradientPct: p.GRADIENT,
    dFwaM: round(fwa.d, 1),
    cover025_30: round(cover(0, 30)),
    cover1_15: round(cover(1, 15)),
    cover1_30: round(cover(1, 30)),
    cover4_30: round(cover(2, 30)),
    maxAccHa: round(maxAcc / 1e4),
    maxIncisionM: round(maxIncision),
    bankfull: reading,
  })
}

// PSCIS closed-bottom culverts.
const culverts = (await load(pscisFile)).filter((f) => {
  const p = f.properties
  if (!f.geometry || p.CROSSING_TYPE_CODE !== 'CBS' || p.LOCATION_CONFIDENCE_IND !== 'Y') return false
  const pt = tile.toGrid([f.geometry.coordinates[0], f.geometry.coordinates[1]])
  return inside(pt[0], pt[1], 100)
})
/**
 * The same tile with a culvert cut through the road at each assessed one, as the design run does
 * once a culvert is placed: road cells within `CUT_M` of the culvert drop to the lowest ground off
 * the road within `CUT_REACH_M`, so the stream passes the fill instead of ponding behind it.
 */
const CUT_M = 10,
  CUT_REACH_M = 20
let cutAcc: Float64Array | null = null
if (culverts.length) {
  const values = Float64Array.from(g.values)
  for (const f of culverts) {
    const [x, y] = tile.toGrid([f.geometry!.coordinates[0], f.geometry!.coordinates[1]])
    let low = Infinity
    for (const j of disc(x, y, CUT_REACH_M))
      if (!tile.roadMask[j] && Number.isFinite(g.values[j])) low = Math.min(low, g.values[j])
    if (Number.isFinite(low))
      for (const j of disc(x, y, CUT_M)) if (tile.roadMask[j] && values[j] > low) values[j] = low
  }
  const cut = { ...g, values }
  const cc = conditionDrainageSurface(cut)
  cutAcc = flowAccumulation(cc.directions, cut, downstreamCells(cc.directions, cut))
}
const crossings: Record<string, unknown>[] = []
for (const f of culverts) {
  const p = f.properties
  if (!f.geometry) continue
  const pt = tile.toGrid([f.geometry.coordinates[0], f.geometry.coordinates[1]]) as XY
  const i = cellOf(g, pt[0], pt[1])
  const near = disc(pt[0], pt[1], 30)
  const at = largest(near)
  const areaHa = at >= 0 ? acc[at] / 1e4 : NaN
  const cutAreaHa = cutAcc ? disc(pt[0], pt[1], CUT_M).reduce((m, j) => Math.max(m, cutAcc![j]), 0) / 1e4 : NaN
  const s = DEFAULT_DRAINAGE_SETTINGS
  const peak = rationalPeakFlow(s.runoffCoefficient, s.rainfallMmPerHr, areaHa)
  const cutPeak = rationalPeakFlow(s.runoffCoefficient, s.rainfallMmPerHr, cutAreaHa)
  const slope = Number(p.CULVERT_SLOPE) > 0 ? Number(p.CULVERT_SLOPE) / 100 : 0.02
  const ch = at >= 0 && acc[at] >= 0.25e4 ? at : largest(near, 0.25)
  const lidarReading = ch >= 0 ? channelReading(upstreamLine(ch, 60), tile.toLonLat(xyOf(ch)) as Coordinate, 20) : null
  const fwa = nearestFwa(pt)
  const fwaReading =
    fwa.line && fwa.d <= 30
      ? channelReading(
          fwa.line.map((q) => tile.toLonLat(q) as Coordinate),
          tile.toLonLat(pointsAlong(fwa.line, fwa.along, fwa.along, 1)[0] ?? pt) as Coordinate,
          20,
        )
      : null
  const fwaCrossing = tile.crossings.reduce((d, x) => Math.min(d, Math.hypot(x.x - pt[0], x.y - pt[1])), Infinity)
  crossings.push({
    id: p.STREAM_CROSSING_ID,
    year: String(p.ASSESSMENT_DATE ?? '').slice(0, 4),
    diameterM: p.DIAMETER_OR_SPAN,
    lengthM: p.LENGTH_OR_WIDTH,
    channelWidthM: p.DOWNSTREAM_CHANNEL_WIDTH,
    streamSlopePct: p.STREAM_SLOPE,
    culvertSlopePct: p.CULVERT_SLOPE,
    widthRatio: p.STREAM_WIDTH_RATIO,
    barrier: p.BARRIER_RESULT_CODE,
    recommendedM: p.RECOMMENDED_DIAMETER_OR_SPAN,
    fishObserved: p.FISH_OBSERVED_IND,
    roadM: round(toRoad[i], 1),
    crossingM: THRESHOLDS_HA.map((_, k) => round(toCrossing[k][i], 1)),
    fwaCrossingM: round(fwaCrossing, 1),
    fwaM: round(fwa.d, 1),
    areaHa: round(areaHa, 3),
    peakM3s: round(peak, 3),
    slopeUsed: slope,
    suggestedM: areaHa > 0 ? minimumDiameter(peak, slope, s.manningN) : null,
    cutAreaHa: round(cutAreaHa, 3),
    cutSuggestedM: cutAreaHa > 0 ? minimumDiameter(cutPeak, slope, s.manningN) : null,
    lidarChannel: lidarReading,
    fwaChannel: fwaReading,
  })
}

process.stdout.write(JSON.stringify({ tile: tile.name, cellM, reaches, crossings }) + '\n')
