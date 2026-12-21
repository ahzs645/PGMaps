/**
 * Whole catchments for points (PSCIS culverts) from NRCan's MRDEM 30 m DTM, read by range from its
 * public cloud-optimized GeoTIFF. A 1:2,500 LiDAR tile is about 1.2 × 1.9 km, and the road
 * designer routes 250 m beyond the road by default: both cut a stream's catchment at their edge.
 * This gives each point its full drainage area and how far up the catchment reaches.
 *
 *   node --import tsx scripts/forestry/drainage-bench/full-catchments.ts <points.json> <out.json>
 *
 * `points.json` is `[{ id, lon, lat }]`. Points are grouped into windows of `WINDOW_M` read with a
 * `MARGIN_M` margin; a catchment that reaches the window's edge is flagged (`edge`), its area then
 * a lower bound.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fromUrl } from 'geotiff'
import proj4 from 'proj4'
import {
  conditionDrainageSurface,
  downstreamCells,
  flowAccumulation,
} from '../../../src/pages/dev-forestry-roads/hydrology'
import type { SurfaceGrid } from '../../../src/pages/dev-forestry-roads/surfaceGrid'

const MRDEM = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif'
const LCC =
  '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'
const WINDOW_M = 10_000
const MARGIN_M = 12_000
/** Snap: the largest drainage within this of the point (the point is a GPS fix on a road). */
const SNAP_M = 45
/** Distances from the point the catchment's reach is reported against: the tool's buffer choices. */
const REACH_M = [250, 500, 1000, 2000]

const [pointsFile, outFile] = process.argv.slice(2)
const points = JSON.parse(await readFile(pointsFile, 'utf8')) as { id: string | number; lon: number; lat: number }[]
const tiff = await fromUrl(MRDEM)
const image = await tiff.getImage()
const [ox, oy] = image.getOrigin()
const [rx, ry] = image.getResolution()
const cellM = rx
const nodata = Number(image.getGDALNoData() ?? -32767)

const groups = new Map<string, { id: string | number; x: number; y: number }[]>()
for (const p of points) {
  const [x, y] = proj4('EPSG:4326', LCC, [p.lon, p.lat])
  const key = `${Math.floor(x / WINDOW_M)},${Math.floor(y / WINDOW_M)}`
  groups.set(key, [...(groups.get(key) ?? []), { id: p.id, x, y }])
}

const out: Record<string, unknown>[] = []
let done = 0
for (const [key, members] of groups) {
  const [gx, gy] = key.split(',').map(Number)
  const x0 = gx * WINDOW_M - MARGIN_M,
    x1 = (gx + 1) * WINDOW_M + MARGIN_M
  const y0 = gy * WINDOW_M - MARGIN_M,
    y1 = (gy + 1) * WINDOW_M + MARGIN_M
  const c0 = Math.floor((x0 - ox) / rx),
    c1 = Math.ceil((x1 - ox) / rx)
  const r0 = Math.floor((y1 - oy) / ry),
    r1 = Math.ceil((y0 - oy) / ry)
  const [band] = (await image.readRasters({ window: [c0, r0, c1, r1] })) as unknown as [ArrayLike<number>]
  const w = c1 - c0,
    h = r1 - r0
  const values = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) values[i] = band[i] === nodata || band[i] < -1000 ? NaN : band[i]
  const grid: SurfaceGrid = {
    origin: [ox + (c0 + 0.5) * rx, oy + (r0 + 0.5) * ry],
    cellM,
    width: w,
    height: h,
    values,
  }
  const c = conditionDrainageSurface(grid)
  const next = downstreamCells(c.directions, grid)
  const acc = flowAccumulation(c.directions, grid, next)
  for (const m of members) {
    const pc = Math.round((m.x - grid.origin[0]) / cellM),
      pr = Math.round((grid.origin[1] - m.y) / cellM)
    const rc = Math.ceil(SNAP_M / cellM)
    let at = -1
    for (let dr = -rc; dr <= rc; dr++)
      for (let dc = -rc; dc <= rc; dc++) {
        const r = pr + dr,
          cc = pc + dc
        if ((dr * cellM) ** 2 + (dc * cellM) ** 2 > SNAP_M ** 2 || r < 0 || cc < 0 || r >= h || cc >= w) continue
        const j = r * w + cc
        if (Number.isFinite(values[j]) && (at < 0 || acc[j] > acc[at])) at = j
      }
    if (at < 0) continue
    // The catchment: every cell whose flow reaches `at`.
    const stack = [at]
    let cells = 0,
      far = 0,
      edge = false
    const beyond = REACH_M.map(() => 0)
    while (stack.length) {
      const j = stack.pop()!
      cells++
      const r = Math.floor(j / w),
        cc = j % w
      if (r === 0 || cc === 0 || r === h - 1 || cc === w - 1) edge = true
      const d = Math.hypot((cc - pc) * cellM, (r - pr) * cellM)
      far = Math.max(far, d)
      REACH_M.forEach((lim, k) => {
        if (d > lim) beyond[k]++
      })
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr,
            c2 = cc + dc
          if ((dr || dc) && rr >= 0 && c2 >= 0 && rr < h && c2 < w && next[rr * w + c2] === j) stack.push(rr * w + c2)
        }
    }
    const cellHa = (cellM * cellM) / 1e4
    out.push({
      id: m.id,
      areaHa: Math.round(cells * cellHa * 100) / 100,
      reachM: Math.round(far),
      shareBeyondM: Object.fromEntries(REACH_M.map((lim, k) => [lim, Math.round((beyond[k] / cells) * 1000) / 1000])),
      edge,
    })
  }
  done += members.length
  console.error(`${done}/${points.length}`)
}
await writeFile(outFile, JSON.stringify(out))
