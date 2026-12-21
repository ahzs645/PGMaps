import { writeArrayBuffer } from 'geotiff'
import { AsyncResult, type Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { fileRasterAtom, hostedRasterAtom, hostedRasterKey, rasterSampleAtom, type RasterOpened } from './raster'

/** A 2 × 2 GeoTIFF in longitude and latitude, west -123, north 54, 0.5° cells. */
const tiff = () =>
  writeArrayBuffer([1, 2, 3, 4], {
    width: 2,
    height: 2,
    ModelPixelScale: [0.5, 0.5, 0],
    ModelTiepoint: [0, 0, 0, -123, 54, 0],
    GeographicTypeGeoKey: 4326,
    GTModelTypeGeoKey: 2,
    GTRasterTypeGeoKey: 1,
  }) as ArrayBuffer

const status = (n: number) => Object.assign(Error(`Failed to fetch: ${n}`), { status: n })

const opened = async (
  atom: Atom.Atom<AsyncResult.AsyncResult<RasterOpened, unknown>>,
  files: Record<string, unknown>,
) => {
  const registry = testRegistry({
    geoTiff: () => import('geotiff'),
    dataFiles: {
      bytes: async (path) => {
        const answer = files[path]
        if (answer instanceof Error) throw answer
        if (answer === undefined) throw status(404)
        return answer as Uint8Array
      },
    },
  })
  return { registry, result: await settled(registry, atom) }
}

describe('CCISS rasters as atoms', () => {
  it('opens the hosted file, else its fallback on a 404, and calls a file not published missing', async () => {
    const bytes = new Uint8Array(tiff())
    const first = await opened(hostedRasterAtom(hostedRasterKey('/a.tif')), { '/a.tif': bytes })
    expect(AsyncResult.isSuccess(first.result) && 'image' in first.result.value && first.result.value.origin).toBe(
      'hosted',
    )
    const fallback = await opened(hostedRasterAtom(hostedRasterKey('/gone.tif', '/b.tif')), { '/b.tif': bytes })
    expect(AsyncResult.isSuccess(fallback.result) && 'image' in fallback.result.value).toBe(true)
    const html = await opened(hostedRasterAtom(hostedRasterKey('/page.tif')), {
      '/page.tif': new TextEncoder().encode('<!doctype html>'),
    })
    expect(AsyncResult.isSuccess(html.result) && html.result.value).toEqual({ missing: true })
    const failed = await opened(hostedRasterAtom(hostedRasterKey('/down.tif', '/b.tif')), { '/down.tif': status(503) })
    expect(AsyncResult.isFailure(failed.result)).toBe(true)
  })

  it('opens the person’s own file and samples the cell under a point', async () => {
    const file = new Blob([tiff()])
    const { registry, result } = await opened(fileRasterAtom(file), {})
    if (!AsyncResult.isSuccess(result) || !('image' in result.value)) throw Error('Not opened.')
    expect(result.value.origin).toBe('file')
    const sample = await settled(registry, rasterSampleAtom(result.value.image, -122.25, 53.25))
    expect(AsyncResult.isSuccess(sample) && sample.value).toEqual({ status: 'value', value: 4, column: 1, row: 1 })
    const outside = await settled(registry, rasterSampleAtom(result.value.image, -100, 53))
    expect(AsyncResult.isSuccess(outside) && outside.value).toEqual({ status: 'outside' })
  })
})
