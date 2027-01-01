import { decode } from 'fast-png'
import { expect, it } from 'vitest'
import { dataUrlBytes } from '@/lib/bytes'
import { writeGeoTiff } from '@/lib/geotiff/writeGeoTiff'
import { loadTiffCodecs } from '@/lib/geotiffCodecs'
import { readRelief } from './relief'

it('opens a ZSTD hillshade with PGMaps decoders and keeps the original GeoTIFF for QGIS', async () => {
  const format = { codec: 'zstd' } as const
  const bytes = writeGeoTiff(
    {
      width: 3,
      height: 2,
      west: 500000,
      north: 5970000,
      cellX: 30,
      cellY: 30,
      epsg: 32610,
      values: Uint8Array.of(0, 1, 127, 254, 250, 255),
      nodata: 250,
    },
    format,
    undefined,
    await loadTiffCodecs(format),
  )
  const relief = await readRelief(bytes.slice().buffer, 'Relief')
  expect(relief.epsg).toBe(32610)
  expect(relief.bounds).toEqual([500000, 5969940, 500090, 5970000])
  expect(relief.tif).toEqual(bytes)
  expect(Array.from(decode(dataUrlBytes(relief.url)).data)).toEqual([0, 1, 127, 254, 255, 255])
})
