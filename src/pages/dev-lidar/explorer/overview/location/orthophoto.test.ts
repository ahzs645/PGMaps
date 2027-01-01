import { writeArrayBuffer } from 'geotiff'
import { describe, expect, it, vi } from 'vitest'
import type { Cloud } from '../../cloud'
import { orthophotoPreview, readOrthophoto, supportsOrthophoto, type Orthophoto } from './orthophoto'

const x = 402050.1,
  y = 5693542.4
const cloud: Cloud = {
  id: 'local',
  label: 'Test',
  size: 2,
  crs: 26911,
  sourceCount: 2,
  origin: [x, y],
  positions: new Float32Array([0, 0, 1, 2, 2, 14]),
  ids: new Uint32Array([0, 1]),
  source: 'fixture',
  heightRange: [1, 14],
  models: [],
  local: { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 },
}

/** Write a real TIFF. Pixel IDs locate off-by-one errors across crops and north/south reversal. */
function photo(width = 2, height = 2, tags: Record<string, unknown> = {}, pixels?: number[]) {
  const values =
    pixels ?? Array.from({ length: width * height }, (_, i) => [i % 256, (i + 1) % 256, (i + 2) % 256]).flat()
  const bands = values.length / (width * height)
  const data: ArrayBuffer = writeArrayBuffer(values, {
    width,
    height,
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 26911,
    ModelPixelScale: [1, 1, 0],
    ModelTiepoint: [0, 0, 0, x, y + 2, 0],
    PhotometricInterpretation: 2,
    SamplesPerPixel: bands,
    ...tags,
  })
  return new File([data], 'unknown-date.tif', { type: 'image/tiff', lastModified: 1234567890 })
}

describe('Local RGB orthophoto', () => {
  it('crops native rows, handles a nonzero raster tiepoint and keeps the user-supplied date', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    try {
      const file = photo(6, 10, { ModelPixelScale: [0.5, 0.25, 0], ModelTiepoint: [2, 3, 0, x + 0.5, y + 1.5, 0] })
      const result = await readOrthophoto(file, cloud, '2024-02-29')
      expect(result).toMatchObject({
        width: 4,
        height: 8,
        west: 0,
        north: 2,
        stepX: 0.5,
        stepY: 0.25,
        date: '2024-02-29',
      })
      expect([...result.rgba.slice(0, 4)]).toEqual([7, 8, 9, 255])
      expect([...result.rgba.slice(-4)]).toEqual([52, 53, 54, 255])
      expect(request).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps fractional offsets without adding a neighbouring cell for projection roundoff', async () => {
    const options = { ModelPixelScale: [0.1, 0.1, 0], ModelTiepoint: [0, 0, 0, x - 0.3, y + 0.9, 0] }
    const plot = { ...cloud, size: 0.5 }
    const exact = await readOrthophoto(photo(10, 10, options), plot, null)
    expect(exact).toMatchObject({ width: 5, height: 5, west: 0, north: 0.5, date: null })
    expect(exact.rgba[0]).toBe(43)
    const partial = await readOrthophoto(
      photo(10, 10, { ...options, ModelTiepoint: [0, 0, 0, x - 0.30001, y + 0.9, 0] }),
      plot,
      null,
    )
    expect(partial.width).toBe(6)
    expect(partial.west).toBeCloseTo(-0.00001, 8)
    const centred = await readOrthophoto(
      photo(2, 2, { GTRasterTypeGeoKey: 2, ModelTiepoint: [0, 0, 0, x + 0.5, y + 1.5, 0] }),
      cloud,
      null,
    )
    expect(centred).toMatchObject({ west: 0, north: 2, width: 2, height: 2 })
  })

  it.each([
    [1, 0, 20, 80],
    [9, 60, 40, 60],
    [22, 20, 100, 0],
    [25, 80, 100, 0],
  ])(
    'clips Nazko detail %i to its actual 20 m square in full-plot coordinates',
    async (detailTile, west, north, row) => {
      const plot: Cloud = {
        ...cloud,
        id: 'nazko',
        crs: 3005,
        size: 100,
        origin: [1163610.5119417312, 886088.8889310315],
        detailTile,
        local: undefined,
      }
      const file = photo(100, 100, {
        ProjectedCSTypeGeoKey: 3005,
        ModelTiepoint: [0, 0, 0, plot.origin[0], plot.origin[1] + 100, 0],
      })
      const clipped = await readOrthophoto(file, plot, null)
      expect(clipped).toMatchObject({ west, north, width: 20, height: 20 })
      expect(clipped.rgba[0]).toBe((row * 100 + west) % 256)
      const elsewhere = photo(2, 2, {
        ProjectedCSTypeGeoKey: 3005,
        ModelTiepoint: [0, 0, 0, plot.origin[0] + 40, plot.origin[1] + 45, 0],
      })
      await expect(readOrthophoto(elsewhere, plot, null)).rejects.toThrow(/overlap/)
    },
  )

  it('retains true black, masks only a full RGB NoData tuple and converts associated alpha', async () => {
    const rgb = [0, 0, 0, 0, 9, 0]
    const plain = await readOrthophoto(photo(2, 1, {}, rgb), cloud, null)
    expect([...plain.rgba]).toEqual([0, 0, 0, 255, 0, 9, 0, 255])
    const masked = await readOrthophoto(photo(2, 1, { GDAL_NODATA: '0' }, rgb), cloud, null)
    expect([...masked.rgba]).toEqual([0, 0, 0, 0, 0, 9, 0, 255])
    const alpha = await readOrthophoto(photo(2, 1, { ExtraSamples: [1] }, [50, 25, 0, 128, 0, 0, 0, 0]), cloud, null)
    expect([...alpha.rgba]).toEqual([100, 50, 0, 128, 0, 0, 0, 0])
    const clear = photo(2, 1, { ExtraSamples: [2] }, [99, 99, 99, 0, 55, 55, 55, 0])
    await expect(readOrthophoto(clear, cloud, null)).rejects.toThrow(/transparent/)
  })

  it('rejects unsupported frames, channels, rotations, invalid dates, unlabelled NIR and non-overlap', async () => {
    expect(supportsOrthophoto({ crs: 0 })).toBe(false)
    expect(supportsOrthophoto({ crs: 3157 })).toBe(true)
    await expect(readOrthophoto(photo(), { ...cloud, crs: 0 }, null)).rejects.toThrow(/projected CRS/)
    await expect(readOrthophoto(photo(), cloud, '2023-02-29')).rejects.toThrow(/capture date/)
    await expect(readOrthophoto(photo(2, 2, { ProjectedCSTypeGeoKey: 3005 }), cloud, null)).rejects.toThrow(
      /EPSG:26911/,
    )
    await expect(readOrthophoto(photo(2, 2, { ProjLinearUnitsGeoKey: 9003 }), cloud, null)).rejects.toThrow(/metres/)
    await expect(
      readOrthophoto(photo(2, 2, { ModelTiepoint: [0, 0, 0, x + 2, y + 1, 0] }), cloud, null),
    ).rejects.toThrow(/overlap/)
    await expect(
      readOrthophoto(
        photo(2, 2, { ModelTransformation: [1, 1, 0, x, 0, -1, 0, y + 2, 0, 0, 0, 0, 0, 0, 0, 1] }),
        cloud,
        null,
      ),
    ).rejects.toThrow(/rotated/)
    await expect(readOrthophoto(photo(2, 2, { BitsPerSample: [16, 16, 16] }), cloud, null)).rejects.toThrow(/8-bit/)
    await expect(readOrthophoto(photo(1, 1, { ExtraSamples: [0] }, [1, 2, 3, 4]), cloud, null)).rejects.toThrow(/alpha/)
  })

  it('checks size and cancellation before decoding pixels', async () => {
    const read = vi.fn(),
      tooLarge = { size: 64_000_001, arrayBuffer: read } as unknown as File
    await expect(readOrthophoto(tooLarge, cloud, null)).rejects.toThrow(/64 MB/)
    const controller = new AbortController()
    controller.abort()
    await expect(readOrthophoto(tooLarge, cloud, null, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(read).not.toHaveBeenCalled()
    const during = new AbortController()
    const file = photo()
    const getBuffer = file.arrayBuffer.bind(file)
    file.arrayBuffer = async () => {
      during.abort()
      return getBuffer()
    }
    await expect(readOrthophoto(file, cloud, null, during.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it.each([
    [4001, /16 million source pixels/],
    [2049, /4,194,304 pixels/],
  ] as const)('rejects a %i square image before allocating the declared pixel array', async (side, error) => {
    // Patch the two SHORT dimension tags of a tiny real TIFF rather than constructing a huge raster.
    const bytes = await photo(2, 2, { ModelPixelScale: [0.0001, 0.0001, 0] }).arrayBuffer()
    const view = new DataView(bytes)
    const littleEndian = view.getUint16(0) === 0x4949
    const directory = view.getUint32(4, littleEndian)
    for (let i = 0; i < view.getUint16(directory, littleEndian); ++i) {
      const entry = directory + 2 + i * 12
      const key = view.getUint16(entry, littleEndian)
      if (key === 256 || key === 257) view.setUint16(entry + 8, side, littleEndian)
    }
    await expect(readOrthophoto(new File([bytes], 'large.tif'), cloud, null)).rejects.toThrow(error)
  })
})

describe('Bounded orthophoto preview', () => {
  const photo: Orthophoto = {
    width: 3,
    height: 1,
    stepX: 0.2,
    stepY: 0.3,
    west: 8.3,
    north: 9.2,
    date: '2024-10-05',
    rgba: new Uint8ClampedArray([100, 0, 0, 255, 0, 200, 0, 255, 0, 0, 100, 255]),
  }
  it('integrates fractional overlaps across odd dimensions without shifting the outer edges', () => {
    const small = orthophotoPreview(photo, 2)
    expect(small).toMatchObject({ width: 2, height: 1, west: 8.3, north: 9.2, date: photo.date, stepY: 0.3 })
    expect(small.stepX * small.width).toBeCloseTo(photo.stepX * photo.width, 10)
    expect([...small.rgba]).toEqual([67, 67, 0, 255, 0, 67, 67, 255])
    expect(orthophotoPreview(photo)).toBe(photo)
    expect(() => orthophotoPreview(photo, 0)).toThrow(/dimensions/)
  })
  it('averages area and alpha without bleeding transparent green into visible colours', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 128])
    const small = orthophotoPreview({ ...photo, width: 2, height: 2, rgba }, 1)
    expect([...small.rgba]).toEqual([170, 0, 85, 96])
    const empty = orthophotoPreview({ ...photo, rgba: new Uint8ClampedArray(12) }, 1)
    expect([...empty.rgba]).toEqual([0, 0, 0, 0])
    const large = orthophotoPreview({ ...photo, width: 641, height: 333, rgba: new Uint8ClampedArray(641 * 333 * 4) })
    expect([large.width, large.height]).toEqual([320, 166])
    expect(large.height * large.stepY).toBeCloseTo(333 * photo.stepY, 10)
  })
})
