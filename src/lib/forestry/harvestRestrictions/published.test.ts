/**
 * The port against the province's own published layer, when it is on disk: the Forest Harvesting
 * Restrictions file geodatabase from the BC Data Catalogue (licence "Access Only", so never committed;
 * `forest_harvesting_restrictions.gdb.zip`, 301 MB, released 24 September 2026). Set
 * `HR_PUBLISHED_ZIP=/path/to/forest_harvesting_restrictions.gdb.zip`. Each box is clipped from the
 * release with GDAL (gdal3.js), read live from DataBC by `readHarvestRestrictions`, and each class
 * compared: classes 1 to 5 within 0.05 ha (the release leaves out class 6, ground with no designation).
 *
 * Measured 20 December 2026 on the four boxes below (2,500–3,000 ha each): every class within 0.01 ha.
 * A designation edited on DataBC since the release moves the answer; read a failure that way first.
 */
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reader } from '@/lib/geo/albersOverlay'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { readHarvestRestrictions } from './read'

const zip = process.env.HR_PUBLISHED_ZIP

/** BC Albers boxes: Prince George (UWR, regional park), West Kelowna (VQO, UWR, OGMA, watersheds),
 * north of Mackenzie (none), Robson Valley near McBride (VQO, community watershed). */
const BOXES: [number, number, number, number][] = [
  [1198000, 991000, 1203000, 997000],
  [1456500, 560500, 1461500, 565500],
  [1181500, 1145500, 1186500, 1150500],
  [1382500, 934500, 1387500, 939500],
]

/** The box as a WGS84 polygon densified every 50 m, so its edges stay straight in BC Albers. */
function boxShape([x0, y0, x1, y1]: number[]): GeoJSON.Polygon {
  const ring: GeoJSON.Position[] = []
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 50)
    for (let i = 0; i < n; i++) ring.push(albersToLngLat(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n))
  }
  edge(x0, y0, x1, y0)
  edge(x1, y0, x1, y1)
  edge(x1, y1, x0, y1)
  edge(x0, y1, x0, y0)
  ring.push(ring[0])
  return { type: 'Polygon', coordinates: [ring] }
}

describe.runIf(!!zip && existsSync(zip))('the published Forest Harvesting Restrictions', () => {
  it(
    'matches the port class by class',
    async () => {
      // gdal3.js ships no types for its Node entry: import it by a variable name so tsc -b leaves it untyped.
      const gdalNode = 'gdal3.js/node.js'
      const { default: initGdalJs } = (await import(/* @vite-ignore */ gdalNode)) as {
        default: (options: { path: string; useWorker: boolean }) => Promise<{
          open: (path: string) => Promise<{ datasets: unknown[] }>
          ogr2ogr: (dataset: unknown, options: string[], outputName?: string) => Promise<unknown>
          getFileBytes: (file: unknown) => Promise<Uint8Array>
        }>
      }
      const Gdal = await initGdalJs({ path: 'node_modules/gdal3.js/dist/package', useWorker: false })
      const ds = (await Gdal.open(zip!)).datasets[0]
      const fetcher: Fetch = (url, init) => fetch(url, init as RequestInit) as never
      for (const box of BOXES) {
        const clipped = await Gdal.ogr2ogr(
          ds,
          ['-f', 'GeoJSON', '-t_srs', 'EPSG:3005', '-spat', ...box.map(String), '-clipsrc', ...box.map(String)],
          'clip',
        )
        const published = JSON.parse(new TextDecoder().decode(await Gdal.getFileBytes(clipped))) as {
          features: { geometry: GeoJSON.Geometry; properties: { harvest_restriction_class_rank: number } }[]
        }
        const want = [0, 0, 0, 0, 0]
        for (const f of published.features)
          want[f.properties.harvest_restriction_class_rank - 1] += reader.read(f.geometry).getArea() / 10_000
        const read = await readHarvestRestrictions({ footprint: boxShape(box), fetch: fetcher, readOn: 'test' })
        expect(read.complete).toBe(true)
        read.summary.byClass.slice(0, 5).forEach((c, i) => expect(Math.abs(c.ha - want[i])).toBeLessThan(0.05))
      }
    },
    15 * 60_000,
  )
})
