import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createLazPerf } from 'laz-perf'
import { planLargeLaz } from './largeLaz'
import { decodeBatch, newScratch } from './largeLazDecode'
import { pointCloudRecords, readPointCloudHeader } from './lasHeader'
import { inspectLas } from './lasInspect'
import { convertedLasBytes, convertedLasPrefix, extendedRecords, lasName } from './lazToLas'

const fixture = () =>
  new File([new Uint8Array(readFileSync('tests/fixtures/restoration-synthetic.laz'))], 'restoration-synthetic.laz')

describe('LAZ to LAS', () => {
  it('writes the same points under the source header, uncompressed, with its CRS', async () => {
    const file = fixture()
    const plan = await planLargeLaz(file, await inspectLas(file))
    const laz = await createLazPerf()
    const { header } = plan
    const { records, count } = await decodeBatch(
      laz,
      {
        compressed: true,
        format: header.pointFormat,
        length: header.pointLength,
        scale: header.scale,
        offset: header.offset,
        chunks: plan.chunks,
        selection: { kind: 'overview', stride: 1 },
      },
      async (c) => new Uint8Array(await file.slice(c.start, c.start + c.bytes).arrayBuffer()),
      newScratch(),
    )
    expect(count).toBe(header.points)
    const extended = await extendedRecords(file, plan)
    const prefix = convertedLasPrefix(plan, extended)
    const las = new Uint8Array(convertedLasBytes(prefix, plan, extended.bytes))
    las.set(prefix)
    las.set(records, prefix.byteLength)
    las.set(extended.bytes, prefix.byteLength + records.byteLength)

    const out = readPointCloudHeader(las)
    expect(out).toMatchObject({
      compressed: false,
      points: header.points,
      pointFormat: header.pointFormat,
      pointLength: header.pointLength,
      epsg: plan.epsg ?? header.epsg,
    })
    expect(out.min).toEqual(header.min)
    expect(out.max).toEqual(header.max)
    expect(las.subarray(out.pointOffset, out.pointOffset + records.byteLength)).toEqual(records)
    // LASzip's record is gone; every other VLR stays.
    const users = (bytes: Uint8Array) => pointCloudRecords(bytes).map((v) => `${v.user}:${v.record}`)
    const source = users(plan.metadata)
    expect(users(las)).toEqual(source.filter((u) => u !== 'laszip encoded:22204'))
    expect(new TextDecoder().decode(las.subarray(58, 75))).toBe('PGMaps LAZ to LAS')
    // And it reads back as an ordinary LAS file.
    expect(await inspectLas(new File([las as BlobPart], 'out.las'))).toMatchObject({ compressed: false, points: count })
  })

  it('names the output after the tile', () => {
    expect(lasName('bc_093g086_4_4_4_xyes_8_utm10_20240713.laz')).toBe('bc_093g086_4_4_4_xyes_8_utm10_20240713.las')
    expect(lasName('tile.copc.laz')).toBe('tile.las')
  })
})
