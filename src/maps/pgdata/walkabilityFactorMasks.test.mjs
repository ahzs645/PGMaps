// The prebuilt walkability masks come from bcdatamapper through the data sync
// (docs/walkability-factor-masks.md). A mask set built from other source files,
// or missing a mask the worker can ask for, would leave the live heatmap
// rasterizing every layer in the browser (41 MB of them) with nothing reported.
import { Buffer } from 'node:buffer'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  EXISTING_GRID_URL,
  MASKS_PUBLIC_PATH,
  collectRequiredMaskSpecs,
  loadWorkerApi,
  publicFilePath,
  sha256,
} from '../../../scripts/lib/walkability-factor-masks.mjs'

const REBUILD = 'run `npm run walkability:build-factor-masks` and commit the result in vendor/bcdatamapper'

describe('prebuilt walkability factor masks', () => {
  const masks = JSON.parse(readFileSync(MASKS_PUBLIC_PATH, 'utf8'))

  it('holds every mask the worker can ask for', async () => {
    const api = await loadWorkerApi()
    const missing = collectRequiredMaskSpecs(api)
      .map(([key]) => key)
      .filter((key) => !masks.masks[key])
    expect(missing, `masks missing; ${REBUILD}`).toEqual([])
    expect(masks.cellSizeM).toBe(api.CELL_M)
  })

  it('holds what the worker rasterizes now', async () => {
    const api = await loadWorkerApi()
    const { rows, cols } = JSON.parse(readFileSync(publicFilePath(EXISTING_GRID_URL), 'utf8'))
    const boundary = '/data/walkability/source/data/public_gis/community_boundary.json'
    const { minX, maxY } = api.readArcgisProjectedBounds(await api.fetchJson(boundary))
    // Points, lines and polygons, at every band and both buffers.
    const layers = ['traffic_signals', 'cycle_network', 'schools', 'intensive_residential_ocp']
    const layerFeatures = {}
    for (const key of layers) layerFeatures[key] = await api.readLayer(key)
    const inputs = { layerFeatures, rows, cols, bounds: { minX, maxY } }
    const specs = collectRequiredMaskSpecs(api).filter(([, { factor }]) => layers.includes(factor.layerKey))
    expect(specs.length).toBeGreaterThan(12)
    const changed = specs.filter(([key, { factor, distanceM }]) => {
      const features = api.activeSourceFeatures(layerFeatures, factor)
      const mask = api.factorMask(inputs, factor, features, distanceM)
      const packed = Buffer.from(masks.masks[key].data, 'base64')
      return mask.some((value, index) => value !== ((packed[index >> 3] >> (index & 7)) & 1))
    })
    expect(
      changed.map(([key]) => key),
      `the worker's rasterization changed; ${REBUILD}`,
    ).toEqual([])
  })

  it('was built from the source files the app now serves', async () => {
    const api = await loadWorkerApi()
    const layerUrls = [...new Set(api.FACTORS.map((factor) => api.LAYERS[factor.layerKey].file))]
    expect(Object.keys(masks.inputs ?? {})).toEqual(expect.arrayContaining(layerUrls))
    const changed = Object.entries(masks.inputs).filter(([url, hash]) => {
      const file = publicFilePath(url)
      return !existsSync(file) || sha256(readFileSync(file)) !== hash
    })
    expect(
      changed.map(([url]) => url),
      `source changed since the masks were built; ${REBUILD}`,
    ).toEqual([])
  })
})
