/**
 * Reads two LiDAR surveys of a city into 1 m grids, one LidarBC sheet at a time, for scripts/trees/build.ts.
 *
 *   PYTHON=/path/with/laspy npm run trees:gather -- prince-george
 *
 * Prince George is 175 sheets and about 115 GB of downloads. Each point cloud is deleted once it has been read, and
 * the grids that stay take about 5 GB. Stopped part way, it goes on where it was.
 */
import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import booleanIntersects from '@turf/boolean-intersects'
import { coordAll } from '@turf/meta'
import type { Feature, Polygon } from 'geojson'
import { readFeatures } from '../city-access/inputs'
import { load } from '../sidewalks/ground'
import { cache, type CityTrees, type SheetFrame } from './grids'

const LIDARBC = 'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer'
const run = promisify(execFile)

type Listed = Feature<Polygon, { maptile: string; year: number; s3Url: string }>

/** The files LidarBC lists over a box: layer 4 is point clouds and layer 5 bare earth. */
async function listed(layer: 4 | 5, bbox: number[]) {
  const all: Listed[] = []
  for (;;) {
    const query = new URLSearchParams({
      where: '1=1',
      geometry: bbox.join(),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      outSR: '4326',
      outFields: 'maptile,year,s3Url',
      orderByFields: 'OBJECTID',
      resultOffset: String(all.length),
      resultRecordCount: '1000',
      f: 'geojson',
    })
    const reply = await fetch(`${LIDARBC}/${layer}/query?${query}`)
    if (!reply.ok) throw new Error(`LidarBC's index answered ${reply.status}`)
    const { features } = (await reply.json()) as { features: Listed[] }
    all.push(...features)
    if (features.length < 1000) return all
  }
}

/** Tries a few times: over this many files one or two connections drop. */
async function download(url: string, file: string) {
  for (let tries = 1; ; tries++)
    try {
      const reply = await fetch(url)
      if (!reply.ok || !reply.body) throw new Error(`${url} answered ${reply.status}`)
      await pipeline(Readable.fromWeb(reply.body as never), createWriteStream(file))
      return
    } catch (error) {
      if (tries === 5) throw error
      await new Promise((resolve) => setTimeout(resolve, 5000 * tries))
    }
}

/** Runs at most `most` at once. */
function limited(most: number) {
  let free = most
  const waiting: (() => void)[] = []
  return async <T>(work: () => Promise<T>) => {
    if (free > 0) free--
    else await new Promise<void>((resolve) => waiting.push(resolve))
    try {
      return await work()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else free++
    }
  }
}

async function gather({ id, surveys, communities }: CityTrees) {
  const folder = join(cache, id)
  mkdirSync(folder, { recursive: true })
  const limits = readFeatures(communities.path) as Feature<Polygon>[]
  const points = limits.flatMap((limit) => coordAll(limit))
  const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]))
  const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b))
  const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b))
  const bbox = [least(xs), least(ys), most(xs), most(ys)]
  const [clouds, ground] = await Promise.all([listed(4, bbox), listed(5, bbox)])
  const names = [...new Set(clouds.map(({ properties }) => properties.maptile))].sort().filter((name) => {
    const sheet = clouds.find(({ properties }) => properties.maptile === name)!
    return limits.some((limit) => booleanIntersects(limit, sheet))
  })
  const urlOf = (files: Listed[], name: string, year?: number) =>
    files
      .filter(({ properties }) => properties.maptile === name && (!year || properties.year === year))
      .sort((a, b) => b.properties.year - a.properties.year)[0]?.properties.s3Url

  // Twice as many downloads as readers, and never more clouds on the disk than both.
  const readers = availableParallelism()
  const [held, reading] = [limited(readers * 3), limited(readers)]
  const started = Date.now()
  let done = 0
  const frames: SheetFrame[] = []
  const wanted = names.flatMap((sheet) => surveys.map((year) => ({ sheet, year })))
  const bare = new Map<string, Promise<{ frame: SheetFrame; file: string }>>()
  const bareOf = (sheet: string) => {
    if (!bare.has(sheet))
      bare.set(
        sheet,
        (async () => {
          const url = urlOf(ground, sheet)
          if (!url) throw new Error(`LidarBC has no bare ground for ${sheet}`)
          const { west, north, width, cells } = await load(url)
          const file = join(folder, `${sheet}-bare.bin`)
          writeFileSync(file, cells)
          return { frame: { sheet, west, north, width, height: cells.length / width }, file }
        })(),
      )
    return bare.get(sheet)!
  }
  const missing: string[] = []
  await Promise.all(
    wanted.map(({ sheet, year }) =>
      held(async () => {
        const { frame, file } = await bareOf(sheet)
        if (year === surveys[0]) frames.push(frame)
        const out = join(folder, `${sheet}-${year}.bin`)
        if (!existsSync(out)) {
          const url = urlOf(clouds, sheet, year)
          if (!url) {
            missing.push(`${sheet} ${year}`)
            return
          }
          const cloud = join(folder, basename(url))
          await download(url, cloud)
          await reading(() =>
            run(process.env.PYTHON ?? 'python3', [
              '-I',
              join(import.meta.dirname, 'canopy.py'),
              cloud,
              file,
              ...[frame.west, frame.north, frame.width, frame.height].map(String),
              `${out}.part`,
            ]),
          )
          renameSync(`${out}.part`, out)
          rmSync(cloud)
        }
        console.log(
          `${++done} of ${wanted.length}: ${sheet} ${year}, ${Math.round((Date.now() - started) / 60000)} min`,
        )
      }),
    ),
  )
  frames.sort((a, b) => a.sheet.localeCompare(b.sheet))
  writeFileSync(join(folder, 'sheets.json'), JSON.stringify(frames))
  if (missing.length) console.log(`Not surveyed: ${missing.join(', ')}`)
}

for (const id of process.argv.slice(2))
  await gather(JSON.parse(readFileSync(join(import.meta.dirname, 'cities', `${id}.json`), 'utf8')) as CityTrees)
