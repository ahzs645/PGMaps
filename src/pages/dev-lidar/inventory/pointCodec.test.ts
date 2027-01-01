import { gzipSync, gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readCore, decodePointColumns } from './pointCodec'

it('keeps older inventory exports readable, including zero and missing labels', async () => {
  const sample = {
    source_sha256: 'sha',
    run_id: 'run',
    chunk: '1-1',
    points: [[-122.12345678, 53.11, 1.25, -0.25, 0, -1, 0, 1, 0, 0, 5]],
  }
  const data = gzipSync(JSON.stringify(sample)).toString('base64')
  expect(await readCore(Response.json({ encoding: 'gzip-base64', data }), true)).toEqual(sample)
  await expect(readCore(Response.json({ encoding: 'other', data }), true)).rejects.toThrow('encoding')
})
it('rejects truncated, oversized and unsupported point column files', () => {
  const raw = new Uint8Array(gunzipSync(readFileSync(new URL('./points/0-28.grid', import.meta.url))))
  expect(decodePointColumns(raw.buffer).points).toHaveLength(660)
  expect(() => decodePointColumns(raw.buffer.slice(0, -1))).toThrow()
  new DataView(raw.buffer).setUint32(4, 0xffffffff, true)
  expect(() => decodePointColumns(raw.buffer)).toThrow()
  raw[3]++
  expect(() => decodePointColumns(raw.buffer)).toThrow('encoding')
})
