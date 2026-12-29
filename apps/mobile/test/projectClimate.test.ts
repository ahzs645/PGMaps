import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync, strFromU8 } from 'fflate'
import { expect, it } from 'vitest'
import { decodeTile, selectBand, type Product, type Grid } from 'bc-climate/deckgl.mjs'
import { sceneLayers } from '@/lib/mapApps/projectScene'
import { projectBook } from '../src/projects/book'
import { reader } from '../src/maps/source'
import { featureDetails, SceneSources } from '../src/projects/sources'

const book = projectBook(
  JSON.parse(
    readFileSync(
      new URL('../../../public/data/projects/bc-climate-seasonal-precipitation.json', import.meta.url),
      'utf8',
    ),
  ),
)!
const styles = book.workspace.layers.map((layer, i) => sceneLayers(book, book.scenes[i], [layer.id]))
const manifest = book.workspace.layers[0].data
const root = manifest.slice(0, manifest.lastIndexOf('/') + 1)

it.each([true, false])('keeps the published Float64 bands when switching chapters (gzip %s)', async (compressed) => {
  const winter = styles[0][0].layer.climate!
  const spring = styles[5][0].layer.climate!
  const count = 3000
  const indices = Array.from({ length: count }, (_, i) => i)
  const grid = {
    id: 'test',
    xEdges: [...indices, count],
    yEdges: [0, 1],
    tiles: [{ id: 't', geometry: 'geometry', col: 0, row: 0, width: count, height: 1, count }],
  }
  const files: Record<string, unknown> = {
    'manifest.json': {
      scenario: 'ssp585',
      format: 'bcdatamapper-native-grid-v1',
      grids: { test: { path: 'grid' } },
      products: [{ id: winter.product, path: 'product' }],
    },
    product: {
      id: winter.product,
      grid: 'test',
      tiles: [{ id: 't', path: 'tile' }],
      bands: [spring, { ...spring, season: 'unused' }, winter],
    },
    grid,
    geometry: { indices },
  }
  const raw = new Uint8Array(count * 3 * 8)
  const view = new DataView(raw.buffer)
  for (let i = 0; i < count * 3; i++) view.setFloat64(i * 8, Math.sin(i), true)
  let reads = 0
  const r = {
    ...reader(new AbortController().signal),
    get: async (url: string) => {
      if (url !== root + 'tile') return Response.json(files[url.slice(root.length)])
      reads++
      return new Response(new Uint8Array(compressed ? gzipSync(raw) : raw))
    },
  }
  const sources = new SceneSources(book)
  for (const [chapter, band] of [
    [0, 2],
    [5, 0],
    [0, 2],
  ]) {
    const [layer] = await sources.load(r, styles[chapter])
    const reading = featureDetails(layer, layer.source!.features[0].properties!)
    expect(reading.detail).toContain('Absolute climatology · SSP5-8.5')
    expect(reading.detail.match(/1971-2000/g)).toHaveLength(1)
    expect(reading.detail).toContain('Cell test:0:0')
    expect(layer.source?.features.map((f) => f.properties?.value)).toEqual(
      indices.map((i) => Math.sin(band * count + i)),
    )
  }
  expect(reads).toBe(1)
  await expect(
    new SceneSources(book).load(
      { ...r, get: async (url) => (url === root + 'tile' ? new Response(raw.slice(8)) : r.get(url)) },
      styles[0],
    ),
  ).rejects.toThrow(/dimensions/)
})

it.skipIf(process.env.PGMAPS_LIVE_PROJECT_SOURCES !== '1')(
  'matches all seasonal values to the web decoder with one request per block',
  async () => {
    const sources = new SceneSources(book)
    const r = reader(AbortSignal.timeout(120000))
    const files = new Map<string, Uint8Array>()
    const capture = {
      ...r,
      get: async (url: string) => {
        const path = url.slice(root.length)
        if (files.has(path)) throw Error('Repeated network request for ' + path)
        const bytes = new Uint8Array(await (await r.get(url)).arrayBuffer())
        files.set(path, bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes)
        return new Response(bytes)
      },
    }
    const json = <T>(path: string): T => JSON.parse(strFromU8(files.get(path)!))
    let checked = 0
    for (const style of styles) {
      const [layer] = await sources.load(capture, style)
      const { product: id, horizon, percentile, measure, baseline, season } = style[0].layer.climate!
      const metadata = json<{ products: { id: string; path: string }[]; grids: Record<string, { path: string }> }>(
        'manifest.json',
      )
      const product = json<Product>(metadata.products.find((p) => p.id === id)!.path)
      const grid = json<Grid>(metadata.grids[product.grid].path)
      const { index } = selectBand(product, { horizon, percentile, measure, baseline, season })
      let pos = 0
      for (const t of grid.tiles) {
        const block = product.tiles.find((b) => b.id === t.id)!
        const { indices } = json<{ indices: number[] }>(t.geometry)
        for (const f of decodeTile(grid, t, indices, files.get(block.path)!, product, index).features) {
          const actual = layer.source!.features[pos++].properties!
          if (actual.value !== f.properties.value || actual.cellId !== f.properties.cellId)
            throw Error('Mismatch at ' + f.properties.cellId)
        }
      }
      expect(pos).toBe(layer.source?.features.length)
      checked += pos
    }
    console.log('Climate comparison', { chapters: styles.length, checked, requests: files.size })
  },
  150000,
)
