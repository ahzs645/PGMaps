/**
 * Decodes Parquet pages of a flat column: the page header, dictionary pages, data pages v1 and v2,
 * definition levels, the RLE / bit-packed hybrid, PLAIN values and dictionary indices. Enough for
 * files written by Arrow (R `arrow`, `pyarrow`) with or without dictionaries. Written for PGMaps from
 * the Parquet format specification (https://github.com/apache/parquet-format, `Encodings.md`,
 * `parquet.thrift`). Decompression is passed in (`Decompress`), so this stays free of DOM, network
 * and WASM.
 */
import { PhysicalType } from './parquetMeta'
import { readThriftStruct, tNumber, tStruct, type ThriftStruct } from './thriftCompact'

export type ParquetValue = number | string | boolean | null
export type Decompress = (codec: number, input: Uint8Array, uncompressedSize: number) => Promise<Uint8Array>

const PAGE_DATA = 0,
  PAGE_DICTIONARY = 2,
  PAGE_DATA_V2 = 3
const ENC_PLAIN = 0,
  ENC_PLAIN_DICTIONARY = 2,
  ENC_RLE = 3,
  ENC_RLE_DICTIONARY = 8

export interface PageHeader {
  type: number
  uncompressedSize: number
  compressedSize: number
  /** Where the page's body starts, after the header, in the bytes it was read from. */
  bodyStart: number
  data?: ThriftStruct
  dictionary?: ThriftStruct
  dataV2?: ThriftStruct
}

export function readPageHeader(bytes: Uint8Array, start = 0): PageHeader {
  const { struct, end } = readThriftStruct(bytes, start)
  return {
    type: tNumber(struct, 1) ?? -1,
    uncompressedSize: tNumber(struct, 2) ?? 0,
    compressedSize: tNumber(struct, 3) ?? 0,
    bodyStart: end,
    data: tStruct(struct, 5),
    dictionary: tStruct(struct, 7),
    dataV2: tStruct(struct, 8),
  }
}

const bitWidth = (max: number) => (max === 0 ? 0 : 32 - Math.clz32(max))

/** Reads `count` values of the RLE / bit-packed hybrid from `bytes[start, end)`. */
export function readHybrid(bytes: Uint8Array, start: number, end: number, width: number, count: number): Uint32Array {
  const out = new Uint32Array(count)
  if (width === 0) return out
  let pos = start,
    n = 0
  const byteWidth = Math.ceil(width / 8)
  while (n < count && pos < end) {
    let header = 0,
      scale = 1
    for (;;) {
      const b = bytes[pos++]
      header += (b & 0x7f) * scale
      if (!(b & 0x80)) break
      scale *= 128
    }
    if (header & 1) {
      // Bit-packed: (header >> 1) groups of 8 values, LSB first.
      const values = (header >>> 1) * 8
      let bitPos = 0
      for (let i = 0; i < values; i++) {
        let v = 0
        for (let b = 0; b < width; b++, bitPos++) {
          const byte = bytes[pos + (bitPos >> 3)]
          if ((byte >> (bitPos & 7)) & 1) v |= 1 << b
        }
        if (n < count) out[n++] = v >>> 0
      }
      pos += (values * width) / 8
    } else {
      const run = header >>> 1
      let v = 0
      for (let b = 0; b < byteWidth; b++) v |= bytes[pos + b] << (8 * b)
      pos += byteWidth
      out.fill(v >>> 0, n, Math.min(count, n + run))
      n += run
    }
  }
  if (n < count) throw Error('Parquet levels or indices ended early.')
  return out
}

/** `count` PLAIN values of `type` from `bytes` at `start`; returns them and where they ended. */
export function readPlain(
  bytes: Uint8Array,
  start: number,
  type: number,
  count: number,
): { values: ParquetValue[]; end: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const values: ParquetValue[] = new Array(count)
  let pos = start
  switch (type) {
    case PhysicalType.BOOLEAN:
      for (let i = 0; i < count; i++) values[i] = ((bytes[pos + (i >> 3)] >> (i & 7)) & 1) === 1
      pos += Math.ceil(count / 8)
      break
    case PhysicalType.INT32:
      for (let i = 0; i < count; i++, pos += 4) values[i] = view.getInt32(pos, true)
      break
    case PhysicalType.INT64:
      for (let i = 0; i < count; i++, pos += 8) values[i] = Number(view.getBigInt64(pos, true))
      break
    case PhysicalType.FLOAT:
      for (let i = 0; i < count; i++, pos += 4) values[i] = view.getFloat32(pos, true)
      break
    case PhysicalType.DOUBLE:
      for (let i = 0; i < count; i++, pos += 8) values[i] = view.getFloat64(pos, true)
      break
    case PhysicalType.BYTE_ARRAY: {
      const decoder = new TextDecoder()
      for (let i = 0; i < count; i++) {
        const length = view.getInt32(pos, true)
        values[i] = decoder.decode(bytes.subarray(pos + 4, pos + 4 + length))
        pos += 4 + length
      }
      break
    }
    default:
      throw Error(`No PLAIN reader for Parquet type ${type}.`)
  }
  return { values, end: pos }
}

/** A dictionary page's values. `bytes` starts at the page header. */
export async function readDictionaryPage(
  bytes: Uint8Array,
  type: number,
  codec: number,
  decompress: Decompress,
): Promise<ParquetValue[]> {
  const header = readPageHeader(bytes)
  if (header.type !== PAGE_DICTIONARY || !header.dictionary) throw Error('Expected a Parquet dictionary page.')
  const body = bytes.subarray(header.bodyStart, header.bodyStart + header.compressedSize)
  const plain = codec === 0 ? body : await decompress(codec, body, header.uncompressedSize)
  return readPlain(plain, 0, type, tNumber(header.dictionary, 1) ?? 0).values
}

function valuesOf(
  bytes: Uint8Array,
  start: number,
  end: number,
  encoding: number,
  type: number,
  count: number,
  dictionary: ParquetValue[] | null,
): ParquetValue[] {
  if (encoding === ENC_RLE_DICTIONARY || encoding === ENC_PLAIN_DICTIONARY) {
    if (!dictionary) throw Error('A dictionary-encoded Parquet page came without its dictionary.')
    const indices = readHybrid(bytes, start + 1, end, bytes[start], count)
    return Array.from(indices, (i) => {
      if (i >= dictionary.length) throw Error('A Parquet dictionary index is out of range.')
      return dictionary[i]
    })
  }
  if (encoding === ENC_PLAIN) return readPlain(bytes, start, type, count).values
  if (encoding === ENC_RLE && type === PhysicalType.BOOLEAN) {
    // Booleans as RLE: a 4-byte length, then the hybrid at bit width 1.
    const length = new DataView(bytes.buffer, bytes.byteOffset + start, 4).getInt32(0, true)
    return Array.from(readHybrid(bytes, start + 4, start + 4 + length, 1, count), (v) => v === 1)
  }
  throw Error(`Parquet encoding ${encoding} is not supported.`)
}

/**
 * One data page's rows, `null` where a row has no value. `bytes` starts at the page header.
 * `maxDefinitionLevel` is 1 for an optional flat column, 0 for a required one.
 */
export async function readDataPage(
  bytes: Uint8Array,
  type: number,
  codec: number,
  maxDefinitionLevel: number,
  dictionary: ParquetValue[] | null,
  decompress: Decompress,
): Promise<ParquetValue[]> {
  const header = readPageHeader(bytes)
  const body = bytes.subarray(header.bodyStart, header.bodyStart + header.compressedSize)
  if (body.length < header.compressedSize) throw Error('A Parquet page was cut short.')
  const width = bitWidth(maxDefinitionLevel)
  let rows: number
  let levels: Uint32Array | null = null
  let values: ParquetValue[]
  if (header.type === PAGE_DATA && header.data) {
    rows = tNumber(header.data, 1) ?? 0
    const page = codec === 0 ? body : await decompress(codec, body, header.uncompressedSize)
    let pos = 0
    if (width > 0) {
      const length = new DataView(page.buffer, page.byteOffset, 4).getInt32(0, true)
      levels = readHybrid(page, 4, 4 + length, width, rows)
      pos = 4 + length
    }
    const present = levels ? levels.reduce((n, l) => n + (l === maxDefinitionLevel ? 1 : 0), 0) : rows
    values = valuesOf(page, pos, page.length, tNumber(header.data, 2) ?? 0, type, present, dictionary)
  } else if (header.type === PAGE_DATA_V2 && header.dataV2) {
    const v2 = header.dataV2
    rows = tNumber(v2, 1) ?? 0
    const defLength = tNumber(v2, 5) ?? 0
    const repLength = tNumber(v2, 6) ?? 0
    if (repLength) throw Error('Repeated Parquet columns are not supported.')
    if (width > 0 && defLength) levels = readHybrid(body, 0, defLength, width, rows)
    const compressed = v2.get(7) !== false
    const rest = body.subarray(defLength + repLength)
    const page =
      codec === 0 || !compressed ? rest : await decompress(codec, rest, header.uncompressedSize - defLength - repLength)
    const present = rows - (tNumber(v2, 2) ?? 0)
    values = valuesOf(page, 0, page.length, tNumber(v2, 4) ?? 0, type, present, dictionary)
  } else {
    throw Error(`Parquet page type ${header.type} is not a data page.`)
  }
  if (!levels) return values
  const out: ParquetValue[] = new Array(rows)
  for (let i = 0, v = 0; i < rows; i++) out[i] = levels[i] === maxDefinitionLevel ? values[v++] : null
  return out
}
