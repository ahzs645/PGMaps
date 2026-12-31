import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ZSTDDecoder } from 'zstddec'
import { readThriftStruct, ThriftReader, utf8 } from './thriftCompact'
import { footerLength, PhysicalType, statValue } from './parquetMeta'
import { readHybrid, readPlain, type Decompress } from './parquetPages'
import { findRows, openParquet, pageLocations, readRows, rowGroupsHolding } from './parquetRanges'

describe('Thrift compact protocol', () => {
  it('reads varints and zigzag numbers past 32 bits', () => {
    expect(new ThriftReader(new Uint8Array([0xac, 0x02])).varint()).toBe(300)
    expect(new ThriftReader(new Uint8Array([0x03])).zigzag()).toBe(-2)
    // 2^40 zigzagged is 2^41: bytes of the varint 2199023255552.
    expect(new ThriftReader(new Uint8Array([0x80, 0x80, 0x80, 0x80, 0x80, 0x40])).zigzag()).toBe(2 ** 40)
  })

  it('reads a struct with short and long field ids, a list, a binary and booleans', () => {
    // field 1 i32 = 7 (0x15 0x0e); field 2 binary "ab" (0x18 0x02 a b); field 20 (long form: 0x05 i32, id 20 zigzag 0x28) = 1;
    // field 21 bool true (0x11); field 22 list<i32> [1,2] (0x19 0x25 0x02 0x04); stop.
    const bytes = new Uint8Array([
      0x15, 0x0e, 0x18, 0x02, 0x61, 0x62, 0x05, 0x28, 0x02, 0x11, 0x19, 0x25, 0x02, 0x04, 0x00,
    ])
    const { struct, end } = readThriftStruct(bytes)
    expect(end).toBe(bytes.length)
    expect(struct.get(1)).toBe(7)
    expect(utf8(struct.get(2) as Uint8Array)).toBe('ab')
    expect(struct.get(20)).toBe(1)
    expect(struct.get(21)).toBe(true)
    expect(struct.get(22)).toEqual([1, 2])
  })

  it('refuses data that ends early', () => {
    expect(() => readThriftStruct(new Uint8Array([0x15]))).toThrow(/ended early/)
  })
})

describe('UTF-8', () => {
  it('decodes as TextDecoder does, invalid sequences included', () => {
    const encoder = new TextEncoder()
    for (const text of ['BULK', 'Rivière à la Pêche', 'Ts’msyen', '温度', '🐟 Q₁₀₀', ''])
      expect(utf8(encoder.encode(text))).toBe(text)
    for (const bytes of [[0xff], [0xc3], [0xe2, 0x82], [0xc0, 0x80], [0xed, 0xa0, 0x80], [0x41, 0x80, 0x42]])
      expect(utf8(new Uint8Array(bytes))).toBe(new TextDecoder().decode(new Uint8Array(bytes)))
  })
})

describe('Parquet encodings', () => {
  it('reads the RLE / bit-packed hybrid', () => {
    // A run of 5 threes at width 2 (header 5<<1 = 10, value 3), then one bit-packed group of 8 at width 1.
    const bytes = new Uint8Array([10, 3, 0x03, 0b10110001])
    expect(Array.from(readHybrid(bytes, 0, 2, 2, 5))).toEqual([3, 3, 3, 3, 3])
    expect(Array.from(readHybrid(bytes, 2, 4, 1, 8))).toEqual([1, 0, 0, 0, 1, 1, 0, 1])
    expect(() => readHybrid(bytes, 0, 2, 2, 6)).toThrow(/ended early/)
  })

  it('reads PLAIN booleans, int32 and strings', () => {
    expect(readPlain(new Uint8Array([0b101]), 0, PhysicalType.BOOLEAN, 3).values).toEqual([true, false, true])
    expect(readPlain(new Uint8Array([0xff, 0xff, 0xff, 0xff]), 0, PhysicalType.INT32, 1).values).toEqual([-1])
    const s = readPlain(new Uint8Array([2, 0, 0, 0, 0x42, 0x55]), 0, PhysicalType.BYTE_ARRAY, 1)
    expect(s).toEqual({ values: ['BU'], end: 6 })
  })

  it('reads the footer length and statistics', () => {
    expect(footerLength(new Uint8Array([0x10, 0, 0, 0, 0x50, 0x41, 0x52, 0x31]))).toBe(16)
    expect(() => footerLength(new Uint8Array(8))).toThrow(/Not a Parquet/)
    expect(statValue(new Uint8Array([1, 0, 0, 0]), PhysicalType.INT32)).toBe(1)
    expect(statValue(new TextEncoder().encode('BULK'), PhysicalType.BYTE_ARRAY)).toBe('BULK')
  })
})

describe('ranged reads of an Arrow-written file', () => {
  // Real rows of wet's published discharge (see scripts/wet/make-wet-fixture.py), data page v1 and v2.
  const files = ['wet-balance-400-subset.parquet', 'wet-routed-400-subset.parquet'].map(
    (name) => new Uint8Array(readFileSync(new URL(`../watershed/fixtures/${name}`, import.meta.url))),
  )
  const decompress: Decompress = async (_codec, input, size) => {
    const d = new ZSTDDecoder()
    await d.init()
    return d.decode(input, size)
  }

  it.each([0, 1])('reads the schema, row groups and several pages (file %i)', async (i) => {
    const bytes = files[i]
    const file = await openParquet(bytes.length, async (s, e) => bytes.slice(s, e), decompress)
    expect(file.meta.columns.map((c) => c.name)).toEqual([
      'linear_feature_id',
      'watershed_group_code',
      'month',
      'runoff_mm',
      'q_m3s',
      'coverage',
      'period',
      'pick',
    ])
    expect(file.meta.rowGroups.map((g) => g.numRows)).toEqual([312, 104])
    expect(rowGroupsHolding(file.meta, 'watershed_group_code', 'KISP')).toEqual([file.meta.rowGroups[1]])
    const group = file.meta.rowGroups[0]
    expect((await pageLocations(file, group, 'q_m3s')).length).toBeGreaterThan(1)
    const rows = await findRows(file, group, 'linear_feature_id', 17057325)
    expect(rows).toHaveLength(13)
    expect(await readRows(file, group, 'month', rows)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(new Set(await readRows(file, group, 'period', rows))).toEqual(new Set(['1981-2010']))
  })
})
