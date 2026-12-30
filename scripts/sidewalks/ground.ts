import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fromArrayBuffer } from 'geotiff'
import proj4 from 'proj4'

const INDEX =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/5/query'
const cache = join(import.meta.dirname, '../../node_modules/.cache/lidarbc-dem')

type Sheet = { url: string; year: number; ring: [number, number][] }
type Loaded = { west: number; north: number; east: number; south: number; width: number; cells: Float32Array }

export type Projection = { forward: (p: [number, number]) => number[]; inverse: (p: [number, number]) => number[] }
export const utm = (zone: number): Projection => proj4('EPSG:4326', `+proj=utm +zone=${zone} +ellps=GRS80 +units=m`)

/** The newest LidarBC 1 m bare-earth sheet for each place that has any of `points` on it. */
async function sheetsFor(bbox: number[], points: [number, number][]) {
  const query = new URLSearchParams({
    where: "spacing='1 metre'",
    geometry: bbox.join(),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    outFields: 'maptile,year,s3Url',
    resultRecordCount: '2000',
    f: 'geojson',
  })
  const reply = await fetch(`${INDEX}?${query}`)
  if (!reply.ok) throw new Error(`LidarBC's index answered ${reply.status}`)
  const newest = new Map<string, Sheet>()
  for (const { properties, geometry } of (await reply.json()).features) {
    const held = newest.get(properties.maptile)
    if (!held || properties.year > held.year)
      newest.set(properties.maptile, {
        url: properties.s3Url,
        year: properties.year,
        ring: geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0][0],
      })
  }
  const margin = 0.0002
  return [...newest.values()].filter(({ ring }) => {
    const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)]
    const [w, e, s, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    return points.some(([x, y]) => x > w - margin && x < e + margin && y > s - margin && y < n + margin)
  })
}

export async function load(url: string): Promise<Loaded> {
  const file = join(cache, basename(url))
  if (!existsSync(file)) {
    const reply = await fetch(url)
    if (!reply.ok) throw new Error(`${url} answered ${reply.status}`)
    mkdirSync(cache, { recursive: true })
    writeFileSync(`${file}.part`, Buffer.from(await reply.arrayBuffer()))
    renameSync(`${file}.part`, file)
  }
  const bytes = readFileSync(file)
  const image = await (
    await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  ).getImage()
  const [west, south, east, north] = image.getBoundingBox()
  if (image.getResolution()[0] !== 1) throw new Error(`${url} is not on a 1 m grid`)
  const cells = Float32Array.from((await image.readRasters({ interleave: true })) as unknown as ArrayLike<number>)
  const missing = image.getGDALNoData()
  cells.forEach((value, i) => value === missing && (cells[i] = NaN))
  return { west, south, east, north, width: image.getWidth(), cells }
}

/** Heights of bare ground at UTM metres, NaN where there is none, from the sheets under `points`. */
export async function readGround(bbox: number[], points: [number, number][]) {
  const sheets = await sheetsFor(bbox, points)
  const loaded: Loaded[] = []
  for (let i = 0; i < sheets.length; i += 6)
    loaded.push(...(await Promise.all(sheets.slice(i, i + 6).map(({ url }) => load(url)))))
  let last = loaded[0]
  const inside = (sheet: Loaded, x: number, y: number) =>
    x >= sheet.west && x < sheet.east && y > sheet.south && y <= sheet.north
  const cell = (x: number, y: number) => {
    if (inside(last, x, y)) {
      const value = last.cells[Math.floor(last.north - y) * last.width + Math.floor(x - last.west)]
      if (!Number.isNaN(value)) return value
    }
    for (const sheet of loaded)
      if (inside(sheet, x, y)) {
        const value = sheet.cells[Math.floor(sheet.north - y) * sheet.width + Math.floor(x - sheet.west)]
        if (!Number.isNaN(value)) {
          last = sheet
          return value
        }
      }
    return NaN
  }
  const height = (x: number, y: number) => {
    const [x0, y0] = [Math.floor(x - 0.5) + 0.5, Math.floor(y - 0.5) + 0.5]
    const [a, b] = [x - x0, y - y0]
    return (
      (cell(x0, y0) * (1 - a) + cell(x0 + 1, y0) * a) * (1 - b) +
      (cell(x0, y0 + 1) * (1 - a) + cell(x0 + 1, y0 + 1) * a) * b
    )
  }
  return { height, sheets: sheets.length, years: [...new Set(sheets.map(({ year }) => year))].sort() }
}
