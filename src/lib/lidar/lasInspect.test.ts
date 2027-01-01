import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { inspectLas } from './lasInspect'

it('accepts an original_row Extra Bytes descriptor only when its uint32 IDs are unchanged', async () => {
  const fixture = readFileSync(
    new URL('../../../tests/fixtures/regional-copc/synthetic-512000-5971500.copc.laz', import.meta.url),
  )
  const descriptor = fixture.indexOf('original_row') - 4
  expect(descriptor).toBeGreaterThan(0)
  const hasRow = async (options: number, scale: number, offset: number) => {
    const bytes = Uint8Array.from(fixture)
    const view = new DataView(bytes.buffer, descriptor, 192)
    view.setUint8(3, options)
    view.setFloat64(112, scale, true)
    view.setFloat64(136, offset, true)
    return (await inspectLas(new File([bytes], 'survey.copc.laz'))).originalRow
  }
  // Values in unused fields have no effect. Flags 8 and 16 enable scale and offset respectively.
  expect(await hasRow(0, 0, 44)).toBe(true)
  expect(await hasRow(24, 1, 0)).toBe(true)
  expect(await hasRow(8, 0.5, 0)).toBe(false)
  expect(await hasRow(16, 1, 1)).toBe(false)
  expect(await hasRow(24, 1, Number.NaN)).toBe(false)
})
