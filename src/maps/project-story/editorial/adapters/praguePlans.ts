import proj4 from 'proj4'
import type { ArcgisRecord, FetchJson } from './arcgisWebMap'

// The three original story web maps still point to discontinued services.
// IPR Prague publishes these same named plans separately in its catalogue:
// https://geoportalpraha.cz/data-a-sluzby/{catalogueId}
const archive = 'https://gs-pub.praha.eu/arcgis/rest/services/arch/mapove_podklady_archiv/MapServer'
const juttner = 'https://gp.iprpraha.cz/imgs/rest/services/arch/arch_plan_juttner_1816/ImageServer'
const plans = {
  1816: { name: 'plan_juttner_1816', catalogueId: '5374334f2c8c446996a174cef7351310' },
  1920: { name: 'plan_vysko_1920', catalogueId: 'dc8da3bd685a417c802a0e4cd8daa4a3' },
  1938: { name: 'plan_orient_1938', catalogueId: 'b5e79ef6b1f04b518bfc458165a43ae1' },
}
function planYear(layer: ArcgisRecord) {
  if (layer.url === juttner && layer.layerType === 'ArcGISTiledImageServiceLayer') return 1816
  if (layer.url !== archive || layer.layerType !== 'ArcGISMapServiceLayer') return
  const ids = layer.visibleLayers
  if (!Array.isArray(ids)) return
  // Match only the two sets of sublayers in the published comparison.
  const selection = [...ids].sort((a, b) => a - b).join(',')
  if (selection === '6,1002,1005,1008,1011,1014,2003,2005,2008,2011') return 1920
  if (selection === '7,1002,1005,1008,1011,1014,2003,2005,2008,2011') return 1938
}
type Point = [number, number]
type Bounds = [number, number, number, number]
type PlanGrid = {
  origin: Point
  extent: Bounds
  levels: { level: number; resolution: number }[]
  edge: number
}
export type PraguePlan = PlanGrid & {
  id: string
  url: string
  credit: string
  catalogue: string
  opacity: number
  minzoom: number
  maxzoom: number
}
export type PlanTile = { id: string; url: string; coordinates: [Point, Point, Point, Point] }

/** The ImageServer exportImage endpoint returns a checkerboard. Its
 * published cache contains the scans in S-JTSK, not XYZ Web Mercator. */
export async function historicalPlan(
  layer: ArcgisRecord,
  id: string,
  fetchJson: FetchJson,
  scaleToZoom: (scale: number) => number,
): Promise<PraguePlan | undefined> {
  const year = planYear(layer)
  if (!year) return
  const { name, catalogueId } = plans[year]
  const url = 'https://gs-pub.praha.eu/imgs/rest/services/arch/' + name + '/ImageServer'
  const data = await fetchJson(url + '?f=json')
  const info = data.tileInfo as {
    origin?: { x: number; y: number }
    cols: number
    rows: number
    lods: PlanGrid['levels']
  }
  const bounds = data.fullExtent as { xmin: number; ymin: number; xmax: number; ymax: number }
  const crs = data.spatialReference as { wkid: number; latestWkid: number }
  if (
    ![102067, 5514].includes(crs?.latestWkid ?? crs?.wkid) ||
    data.name !== 'arch/' + name ||
    !info?.origin ||
    info.cols !== 512 ||
    info.rows !== 512 ||
    !Array.isArray(info.lods) ||
    !bounds
  )
    return
  const origin: Point = [info.origin.x, info.origin.y]
  const extent: Bounds = [bounds.xmin, bounds.ymin, bounds.xmax, bounds.ymax]
  const levels = info.lods
    .filter(
      ({ level, resolution }) =>
        Number.isSafeInteger(level) && level >= 0 && Number.isFinite(resolution) && resolution >= 0.1,
    )
    .sort((a, b) => b.resolution - a.resolution)
  if (![...origin, ...extent].every(Number.isFinite) || !levels.length) return
  return {
    id,
    url,
    origin,
    extent,
    levels,
    edge: info.cols,
    credit: 'IPR Prague · ' + year + ' plan · alternate service',
    catalogue: 'https://geoportalpraha.cz/data-a-sluzby/' + catalogueId,
    opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
    minzoom: scaleToZoom(Number(data.minScale || 750000)),
    maxzoom: scaleToZoom(Number(data.maxScale || 500)),
  }
}

// EPSG:5514 with Czechia's S-JTSK to WGS84 operation EPSG:5239.
const grid = proj4(
  'EPSG:4326',
  '+proj=krovak +lat_0=49.5 +lon_0=24.8333333333333 +alpha=30.2881397527778 +k=0.9999 +x_0=0 +y_0=0 +ellps=bessel +towgs84=572.213,85.334,461.94,-4.9732,-1.529,-5.2484,3.5378 +units=m +no_defs',
)
const corner = (x: number, y: number) => grid.inverse([x, y]) as Point

/** Share checked tile addresses and corner registration between both renderers.
 * Use coarser published levels on large viewports to bound the source count. */
export function planTiles(plan: PraguePlan, bounds: Bounds, zoom: number): PlanTile[] {
  if (!Number.isFinite(zoom) || zoom < plan.minzoom || zoom >= plan.maxzoom || !bounds.every(Number.isFinite)) return []
  const [w, s, e, n] = bounds
  if (w >= e || s >= n || e < 14 || w > 15 || n < 49.8 || s > 50.4) return []
  const projected = [
    [w, s],
    [w, n],
    [e, s],
    [e, n],
  ].map((point) => grid.forward(point))
  const x = projected.map((p) => p[0]),
    y = projected.map((p) => p[1])
  const west = Math.max(plan.extent[0], Math.min(...x)),
    south = Math.max(plan.extent[1], Math.min(...y))
  const east = Math.min(plan.extent[2], Math.max(...x)),
    north = Math.min(plan.extent[3], Math.max(...y))
  if (!(west < east && south < north)) return []
  const target = (40075016.68557849 * Math.cos(((n + s) * Math.PI) / 360)) / (512 * 2 ** zoom)
  const preferred = plan.levels.reduce(
    (best, l, i) =>
      Math.abs(Math.log(l.resolution / target)) < Math.abs(Math.log(plan.levels[best].resolution / target)) ? i : best,
    0,
  )
  const [ox, oy] = plan.origin
  for (let i = preferred; i >= 0; i--) {
    const { level, resolution } = plan.levels[i]
    const step = plan.edge * resolution
    const col = Math.floor((west - ox) / step),
      row = Math.floor((oy - north) / step)
    const endCol = Math.ceil((east - ox) / step),
      endRow = Math.ceil((oy - south) / step)
    if ((endCol - col) * (endRow - row) > 12) continue
    const tiles: PlanTile[] = []
    for (let r = row; r < endRow; r++)
      for (let c = col; c < endCol; c++) {
        const left = ox + c * step,
          right = ox + (c + 1) * step,
          top = oy - r * step,
          bottom = oy - (r + 1) * step
        tiles.push({
          id: plan.id + '-' + plan.url.split('/').at(-2) + '-' + level + '-' + r + '-' + c,
          url: plan.url + '/tile/' + level + '/' + r + '/' + c,
          coordinates: [corner(left, top), corner(right, top), corner(right, bottom), corner(left, bottom)],
        })
      }
    return tiles
  }
  return []
}
