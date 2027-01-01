import { readFileSync } from 'node:fs'
import { createLazPerf } from 'laz-perf'
import { describe, expect, it, vi } from 'vitest'
import { planLargeLaz, rawVlrs, supportsLazBatch, type LargeLazPlan } from './largeLaz'
import { pointDecoderFactory } from './lazBatch'
import { eachPoint, type PointDecoder } from './tileChm'

const url = 'data:application/wasm;base64,' + readFileSync('src/lib/lidar/laz_batch.wasm').toString('base64')
async function fixture() {
  const file = new File([new Uint8Array(readFileSync('tests/fixtures/restoration-synthetic.laz'))], 'sample.laz')
  const plan = await planLargeLaz(file, { epsg: 3157, crsRecords: [] })
  const { start, bytes } = plan.chunks[0]
  const chunk = new Uint8Array(await file.slice(start, start + bytes).arrayBuffer())
  const lazy = vi.fn(() => createLazPerf())
  const create = pointDecoderFactory(lazy, url)
  return { plan, chunk, lazy, create }
}
async function rows(decoder: PointDecoder, plan: LargeLazPlan, chunk: Uint8Array) {
  const points: number[][] = []
  await eachPoint(
    decoder,
    plan,
    async () => chunk,
    (x, y, z, cls, withheld) => points.push([x, y, z, cls, Number(withheld)]),
  )
  return points
}

describe('selective LAZ decompression', () => {
  it('matches every raw record and preserves order across chunk and job boundaries', async () => {
    const { plan, chunk, lazy, create } = await fixture()
    const module = await create(plan)
    const expected = await rows(await createLazPerf(), plan, chunk)
    const pair = {
      ...plan,
      header: { ...plan.header, points: 160 },
      chunks: [plan.chunks[0], { ...plan.chunks[0], firstPoint: 80 }],
    }
    expect(await rows(module, pair, chunk)).toEqual([...expected, ...expected])
    expect(module).toMatchObject({ batchCalls: 2, batchPoints: 160 })
    const next = await create(plan)
    expect(await rows(next, plan, chunk)).toEqual(expected)
    expect(next).toMatchObject({ batchCalls: 1, batchPoints: 80 })
    expect(lazy).not.toHaveBeenCalled()
  })
  it('preserves signed XYZ and separates the withheld flag from the full eight-bit class', async () => {
    const { plan, chunk, create } = await fixture()
    const decoder = await create(plan)
    const single = chunk.slice(0, 70)
    const view = new DataView(single.buffer)
    single.fill(0, 30)
    view.setUint32(30, 1, true)
    view.setInt32(0, -1234, true)
    view.setInt32(4, 2147483647, true)
    view.setInt32(8, -42, true)
    single[15] = 0x0c
    single[16] = 235
    const one = {
      ...plan,
      header: { ...plan.header, points: 1 },
      chunks: [{ ...plan.chunks[0], bytes: 70, points: 1 }],
    }
    expect(await rows(decoder, one, single)).toEqual([[-1234, 2147483647, -42, 235, 1]])
    single[15] = 0x08
    expect(await rows(decoder, one, single)).toEqual([[-1234, 2147483647, -42, 235, 0]])
    expect(decoder).toMatchObject({ batchCalls: 2, batchPoints: 2 })
  })
  it('reserves the full reader for unsupported layouts and full record requests', async () => {
    const { plan, create, lazy } = await fixture()
    expect(supportsLazBatch(plan)).toBe(true)
    for (const header of [{ compressed: false }, { pointFormat: 7 }, { pointLength: 31 }]) {
      expect(supportsLazBatch({ ...plan, header: { ...plan.header, ...header } })).toBe(false)
    }
    const v = rawVlrs(plan.metadata).find((r) => r.record === 22204)!.data
    for (const offset of [0, 2, 32, 34, 36, 38]) {
      v[offset]++
      expect(supportsLazBatch(plan)).toBe(false)
      v[offset]--
    }
    v[38] = 4
    expect(await create(plan)).toBe(await create())
    expect(lazy).toHaveBeenCalledTimes(1)
  })
  it('keeps the full estimate and decoder for oversized fixed chunks, allowing short and variable chunks', async () => {
    const { plan, create } = await fixture()
    const v = rawVlrs(plan.metadata).find((r) => r.record === 22204)!.data
    const view = new DataView(v.buffer, v.byteOffset, v.length)
    const large = { ...plan, header: { ...plan.header, points: 200000 } }
    view.setUint32(12, 65537, true)
    expect(supportsLazBatch(plan)).toBe(true) // a single short chunk
    expect(supportsLazBatch(large)).toBe(false)
    expect(await create(large)).toBe(await create())
    view.setUint32(12, 65536, true)
    expect(supportsLazBatch(large)).toBe(true)
    view.setUint32(12, 0xffffffff, true)
    expect(supportsLazBatch(large)).toBe(true)
  })
  it('retries a rejected batch once without keeping any partial output', async () => {
    const { plan, chunk, create, lazy } = await fixture()
    const decoder = await create(plan)
    if (!('decodeXYZ' in decoder)) throw Error('Expected a batch decoder')
    expect(decoder.decodeXYZ(chunk, 65537)).toBeNull()
    expect(decoder.decodeXYZ(new Uint8Array((4 << 20) + 1), 80)).toBeNull()
    const expected = await rows(await createLazPerf(), plan, chunk)
    expect(await rows(decoder, plan, chunk)).toEqual(expected)
    // A mismatching embedded count rejects the batch. The original reader
    // uses the chunk table's count and still decodes the full payload.
    chunk[30]++
    expect(await rows(decoder, plan, chunk)).toEqual(expected)
    expect(decoder).toMatchObject({ batchCalls: 1, batchPoints: 80 })
    expect(lazy).toHaveBeenCalledTimes(1)
    expect(await create(plan)).toBe(await create())
  })
  it('checks layer lengths and never reads past truncated input', async () => {
    const { plan, chunk, create } = await fixture()
    const decoder = await create(plan)
    if (!('decodeXYZ' in decoder)) throw Error('Expected a batch decoder')
    await expect(rows(decoder, plan, chunk.subarray(1))).rejects.toThrow('ended early')
    chunk.fill(255, 34, 38)
    expect(decoder.decodeXYZ(chunk, 80)).toBeNull()
    expect(decoder.batchPoints).toBe(0)
  })
  it('uses the original reader when the batch module is unavailable', async () => {
    const { plan, chunk, lazy } = await fixture()
    const create = pointDecoderFactory(lazy, 'data:application/wasm,invalid')
    expect(await rows(await create(plan), plan, chunk)).toHaveLength(80)
    expect(lazy).toHaveBeenCalledTimes(1)
  })
})
