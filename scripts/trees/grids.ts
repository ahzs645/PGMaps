import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { Feature, Point, LineString, Polygon } from 'geojson'
import { metresToLine } from '../city-access/geo'
import type { LonLat } from '../../src/lib/cityAccess/types'
import { load, type Projection } from '../sidewalks/ground'

const LIDARBC = 'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer'
const cache = join(import.meta.dirname, '../../node_modules/.cache/tree-change')

/** The files LidarBC lists for a sheet: layer 4 is point clouds and layer 5 bare earth. */
async function filesFor(layer: 4 | 5, sheet: string): Promise<{ url: string; year: number }[]> {
  const query = new URLSearchParams({ where: `maptile='${sheet}'`, outFields: '*', returnGeometry: 'false', f: 'json' })
  const reply = await fetch(`${LIDARBC}/${layer}/query?${query}`)
  if (!reply.ok) throw new Error(`LidarBC's index answered ${reply.status}`)
  return ((await reply.json()).features as { attributes: { s3Url: string; year: number } }[]).map(
    ({ attributes: { s3Url, year } }) => ({ url: s3Url, year }),
  )
}

async function download(url: string) {
  const file = join(cache, basename(url))
  if (existsSync(file)) return file
  const reply = await fetch(url)
  if (!reply.ok || !reply.body) throw new Error(`${url} answered ${reply.status}`)
  await pipeline(Readable.fromWeb(reply.body as never), createWriteStream(`${file}.part`))
  renameSync(`${file}.part`, file)
  return file
}

export type Frame = { west: number; north: number; width: number; height: number }
export type Survey = {
  year: number
  top: Float32Array
  ground: Float32Array
  several: Float32Array
  high: Float32Array
}

/** Bare ground and the wanted surveys of one sheet, on the ground's own 1 m grid. */
export async function readSheet(sheet: string, years: number[]) {
  mkdirSync(cache, { recursive: true })
  const newest = (await filesFor(5, sheet)).sort((a, b) => b.year - a.year)[0]
  const bare = await load(newest.url)
  const frame: Frame = { west: bare.west, north: bare.north, width: bare.width, height: bare.cells.length / bare.width }
  const ground = join(cache, `${sheet}-bare.bin`)
  writeFileSync(ground, bare.cells)
  const clouds = await filesFor(4, sheet)
  const surveys = await Promise.all(
    years.map(async (year): Promise<Survey> => {
      const cloud = clouds.find((one) => one.year === year)
      if (!cloud) throw new Error(`LidarBC has no ${year} point cloud for ${sheet}`)
      const out = join(cache, `${sheet}-${year}.bin`)
      if (!existsSync(out)) {
        const { west, north, width, height } = frame
        await promisify(execFile)(process.env.PYTHON ?? 'python3', [
          '-I',
          join(import.meta.dirname, 'canopy.py'),
          await download(cloud.url),
          ground,
          ...[west, north, width, height].map(String),
          `${out}.part`,
        ])
        renameSync(`${out}.part`, out)
      }
      const bytes = readFileSync(out)
      const size = frame.width * frame.height
      const all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
      const [top, floor, several, high] = [0, 1, 2, 3].map((i) => all.slice(i * size, (i + 1) * size))
      return { year, top, ground: floor, several, high }
    }),
  )
  return { frame, bare: bare.cells, surveys }
}

type NotTrees = { service: string; layers: { path: string; metres: number }[] }

/** Marks the cells on or within a few metres of buildings, street lights and bridges, from the city's open maps. */
export async function blockedCells({ service, layers }: NotTrees, frame: Frame, projection: Projection, name: string) {
  const { west, north, width, height } = frame
  const blocked = new Uint8Array(width * height)
  const corner = (x: number, y: number) => projection.inverse([x, y])
  const [w, s] = corner(west, north - height)
  const [e, n] = corner(west + width, north)
  for (const [k, { path, metres }] of layers.entries()) {
    const file = join(cache, `${name}-${k}.json`)
    if (!existsSync(file)) {
      const all: Feature[] = []
      for (let page: Feature[] = []; !all.length || page.length === 1000; ) {
        const query = new URLSearchParams({
          where: '1=1',
          geometry: [w - 0.001, s - 0.001, e + 0.001, n + 0.001].join(),
          geometryType: 'esriGeometryEnvelope',
          inSR: '4326',
          outSR: '4326',
          outFields: 'OBJECTID',
          orderByFields: 'OBJECTID',
          resultOffset: String(all.length),
          resultRecordCount: '1000',
          f: 'geojson',
        })
        const reply = await fetch(`${service}/${path}/query?${query}`)
        if (!reply.ok) throw new Error(`${path} answered ${reply.status}`)
        page = (await reply.json()).features
        if (!page.length) break
        all.push(...page)
      }
      writeFileSync(file, JSON.stringify(all))
    }
    for (const feature of JSON.parse(readFileSync(file, 'utf8')) as Feature<Point | LineString | Polygon>[]) {
      const { type, coordinates } = feature.geometry
      const lines = (
        type === 'Point' ? [[coordinates]] : type === 'LineString' ? [coordinates] : coordinates
      ) as LonLat[][]
      const metric = lines.flat().map((point) => projection.forward(point))
      const [xs, ys] = [metric.map(([x]) => x - west), metric.map(([, y]) => north - y)]
      const range = (values: number[], most: number) =>
        [Math.floor(Math.min(...values) - metres), Math.ceil(Math.max(...values) + metres)].map((value) =>
          Math.max(0, Math.min(most, value)),
        )
      const [[x0, x1], [y0, y1]] = [range(xs, width), range(ys, height)]
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const point = corner(west + x + 0.5, north - y - 0.5) as LonLat
          const on = type === 'Polygon' && booleanPointInPolygon(point, feature as Feature<Polygon>)
          if (on || lines.some((line) => metresToLine(point, line.length > 1 ? line : [line[0], line[0]]) <= metres))
            blocked[y * width + x] = 1
        }
    }
  }
  return blocked
}
