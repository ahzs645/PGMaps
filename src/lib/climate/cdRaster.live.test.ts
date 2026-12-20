/**
 * cd's area extraction against numbers cd publishes, over the live ERA5-Land rasters. Off by default
 * (network and a cd checkout for its GeoPackages):
 * `PGMAPS_CD_CHECKOUT=/path/to/cd npx vitest run src/lib/climate/cdRaster.live.test.ts`.
 *
 * 1. cd's README: `example_aoi_kotl.gpkg` through `cd_extract()` → baseline 1951–1980 → anomalies →
 *    `cd_trend(trend_start = 1951)` prints slope 0.025 °C/yr, 75 years, total change 1.9 °C, p 0.
 * 2. The Kootenay Lake vignette's precomputed KOTL series (`context_kootenay_lake.gpkg`'s `wsgs`): read
 *    from today's rasters it runs 0.03–0.11 °C warmer every year, with the same trend; cd's NEWS says
 *    those series predate the current builds ("lack the new columns until … re-run"), so the bound
 *    is the observed gap, not a match.
 */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { cdRasterUrl, readAreaSeries, type AreaSeries, type GeoTiffImageLike } from './cdRaster'
import { cdVariable, departure } from './climateDeparture'

/** A GeoPackage geometry blob's polygon(s): the `GP` header, then WKB (Polygon or MultiPolygon only). */
function gpkgArea(blob: Uint8Array): GeoJSON.Polygon | GeoJSON.MultiPolygon {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const flags = blob[3]
  const envelope = [0, 32, 48, 48, 64][(flags >> 1) & 7]
  let pos = 8 + envelope
  const polygon = (little: boolean) => {
    const rings: number[][][] = []
    const nRings = view.getUint32(pos, little)
    pos += 4
    for (let r = 0; r < nRings; r++) {
      const n = view.getUint32(pos, little)
      pos += 4
      const ring: number[][] = []
      for (let i = 0; i < n; i++, pos += 16) ring.push([view.getFloat64(pos, little), view.getFloat64(pos + 8, little)])
      rings.push(ring)
    }
    return rings
  }
  const header = () => {
    const little = blob[pos] === 1
    const type = view.getUint32(pos + 1, little) % 1000
    pos += 5
    return { little, type }
  }
  const top = header()
  if (top.type === 3) return { type: 'Polygon', coordinates: polygon(top.little) }
  if (top.type !== 6) throw Error(`WKB type ${top.type}`)
  const n = view.getUint32(pos, top.little)
  pos += 4
  const coordinates: number[][][][] = []
  for (let i = 0; i < n; i++) coordinates.push(polygon(header().little))
  return { type: 'MultiPolygon', coordinates }
}

const checkout = process.env.PGMAPS_CD_CHECKOUT
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/cd-kootenay-lake.json', import.meta.url), 'utf8'))

async function areaFrom(file: string, sql: string) {
  const initSqlJs = (await import('sql.js')).default
  const db = new (await initSqlJs()).Database(readFileSync(`${checkout}/inst/extdata/${file}`))
  return gpkgArea(db.exec(sql)[0].values[0][0] as Uint8Array)
}

async function tmeanAnnual(area: GeoJSON.Polygon | GeoJSON.MultiPolygon): Promise<AreaSeries> {
  const { fromUrl } = await import('geotiff')
  const image = (await (await fromUrl(cdRasterUrl('tmean', 'annual'))).getImage(0)) as unknown as GeoTiffImageLike
  return readAreaSeries(image, area)
}

it.skipIf(!checkout)(
  "reproduces cd's README: Kootenay Lake group, annual mean temperature trend",
  async () => {
    const series = await tmeanAnnual(await areaFrom('example_aoi_kotl.gpkg', 'select geom from example_aoi_kotl'))
    const t = departure(series, cdVariable('tmean')!).trends.find((x) => x.trendStart === 1951)!
    console.log(`${series.cells} cells`, t)
    expect(t.nYears).toBe(75)
    expect(Number(t.slope.toFixed(3))).toBe(0.025)
    expect(Number(t.totalChange.toFixed(1))).toBe(1.9)
    expect(t.pValue).toBe(0)
  },
  600_000,
)

it.skipIf(!checkout)(
  "comes within 0.12 °C a year of the vignette's KOTL series, with its trend",
  async () => {
    const published = fixture().kotl_tmean_annual
    const series = await tmeanAnnual(
      await areaFrom('context_kootenay_lake.gpkg', "select geom from wsgs where code = 'KOTL'"),
    )
    const byYear = new Map(series.years.map((y, i) => [y, series.values[i]]))
    const gaps = (published.series.years as number[]).map((y, i) => (byYear.get(y) ?? NaN) - published.series.values[i])
    console.log(`${series.cells} cells; gap ${Math.min(...gaps).toFixed(4)} to ${Math.max(...gaps).toFixed(4)} °C`)
    expect(Math.min(...gaps)).toBeGreaterThan(0)
    expect(Math.max(...gaps)).toBeLessThan(0.12)
    const trends = departure(series, cdVariable('tmean')!).trends
    for (const p of published.trend) {
      const t = trends.find((x) => x.trendStart === p.trend_start)!
      console.log(p.trend_start, t.slope, p.slope, t.pValue, p.mk_pvalue)
      expect(Math.abs(t.slope - p.slope)).toBeLessThanOrEqual(0.002)
      expect(t.nYears).toBe(p.n_years)
    }
  },
  600_000,
)
