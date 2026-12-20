/**
 * Parquet's file metadata, column chunks and page indexes, read from the footer with
 * `thriftCompact.ts`. Only the fields a ranged reader needs: the flat schema, each row group's
 * column chunks with their byte ranges, statistics and page-index locations. Written for PGMaps
 * from the Parquet format specification (https://github.com/apache/parquet-format, Apache-2.0,
 * `parquet.thrift` field numbers). Pure: no DOM or network access.
 */
import { readThriftStruct, tBytes, tList, tNumber, tString, tStruct, type ThriftStruct } from './thriftCompact'

/** Parquet's physical types (parquet.thrift `Type`). */
export const PhysicalType = {
  BOOLEAN: 0,
  INT32: 1,
  INT64: 2,
  INT96: 3,
  FLOAT: 4,
  DOUBLE: 5,
  BYTE_ARRAY: 6,
  FIXED_LEN_BYTE_ARRAY: 7,
} as const

/** Compression codecs (parquet.thrift `CompressionCodec`). */
export const Codec = { UNCOMPRESSED: 0, SNAPPY: 1, GZIP: 2, ZSTD: 6 } as const

export interface ColumnSchema {
  name: string
  type: number
  /** 0 required, 1 optional, 2 repeated. */
  repetition: number
  /** 1 for an optional column at the top level, 0 for a required one. */
  maxDefinitionLevel: number
}

export interface ColumnChunkMeta {
  name: string
  type: number
  codec: number
  numValues: number
  dataPageOffset: number
  dictionaryPageOffset: number | null
  totalCompressedSize: number
  /** Raw min/max as written (plain encoding of the type), when the writer kept them. */
  min: Uint8Array | null
  max: Uint8Array | null
  offsetIndex: { offset: number; length: number } | null
  columnIndex: { offset: number; length: number } | null
}

export interface RowGroupMeta {
  numRows: number
  /** The row group's first row in the file. */
  firstRow: number
  columns: Map<string, ColumnChunkMeta>
}

export interface ParquetMeta {
  numRows: number
  columns: ColumnSchema[]
  rowGroups: RowGroupMeta[]
}

export interface PageLocation {
  offset: number
  compressedSize: number
  /** First row of the page, within its row group. */
  firstRow: number
}

export interface ColumnIndex {
  nullPages: boolean[]
  min: Uint8Array[]
  max: Uint8Array[]
}

/** The footer's length from the file's last 8 bytes (`<length:int32 LE>PAR1`). */
export function footerLength(tail8: Uint8Array): number {
  if (tail8.length < 8) throw Error('A Parquet file ends with 8 bytes; fewer were read.')
  const magic = String.fromCharCode(...tail8.subarray(tail8.length - 4))
  if (magic !== 'PAR1') throw Error('Not a Parquet file (no PAR1 at the end).')
  return new DataView(tail8.buffer, tail8.byteOffset + tail8.length - 8, 4).getInt32(0, true)
}

function columnChunk(chunk: ThriftStruct): ColumnChunkMeta {
  const meta = tStruct(chunk, 3)
  if (!meta) throw Error('A Parquet column chunk has no metadata (an external file is not supported).')
  const path = tList(meta, 3).map((p) => new TextDecoder().decode(p as Uint8Array))
  const stats = tStruct(meta, 12)
  const offsetIndexOffset = tNumber(chunk, 4)
  const offsetIndexLength = tNumber(chunk, 5)
  const columnIndexOffset = tNumber(chunk, 6)
  const columnIndexLength = tNumber(chunk, 7)
  return {
    name: path.join('.'),
    type: tNumber(meta, 1) ?? -1,
    codec: tNumber(meta, 4) ?? 0,
    numValues: tNumber(meta, 5) ?? 0,
    dataPageOffset: tNumber(meta, 9) ?? 0,
    dictionaryPageOffset: tNumber(meta, 11) ?? null,
    totalCompressedSize: tNumber(meta, 7) ?? 0,
    // min_value / max_value (6, 5) are the ones ordered by the column's own order; min / max (2, 1) are legacy.
    min: (stats && (tBytes(stats, 6) ?? tBytes(stats, 2))) ?? null,
    max: (stats && (tBytes(stats, 5) ?? tBytes(stats, 1))) ?? null,
    offsetIndex:
      offsetIndexOffset != null && offsetIndexLength ? { offset: offsetIndexOffset, length: offsetIndexLength } : null,
    columnIndex:
      columnIndexOffset != null && columnIndexLength ? { offset: columnIndexOffset, length: columnIndexLength } : null,
  }
}

/** The file's metadata from its footer bytes (the Thrift `FileMetaData`, without the trailing 8 bytes). */
export function parseFileMeta(footer: Uint8Array): ParquetMeta {
  const { struct } = readThriftStruct(footer)
  const schema = tList(struct, 2) as ThriftStruct[]
  const columns: ColumnSchema[] = []
  // The first element is the root; a flat file lists its leaves after it with no children.
  for (const element of schema.slice(1)) {
    if ((tNumber(element, 5) ?? 0) > 0) throw Error('Nested Parquet columns are not supported.')
    const repetition = tNumber(element, 3) ?? 0
    columns.push({
      name: tString(element, 4) ?? '',
      type: tNumber(element, 1) ?? -1,
      repetition,
      maxDefinitionLevel: repetition === 1 ? 1 : 0,
    })
  }
  let firstRow = 0
  const rowGroups = (tList(struct, 4) as ThriftStruct[]).map((group) => {
    const numRows = tNumber(group, 3) ?? 0
    const chunks = (tList(group, 1) as ThriftStruct[]).map(columnChunk)
    const out: RowGroupMeta = { numRows, firstRow, columns: new Map(chunks.map((c) => [c.name, c])) }
    firstRow += numRows
    return out
  })
  return { numRows: tNumber(struct, 3) ?? 0, columns, rowGroups }
}

/** An `OffsetIndex`: where each data page of a column chunk starts and its first row. */
export function parseOffsetIndex(bytes: Uint8Array): PageLocation[] {
  const { struct } = readThriftStruct(bytes)
  return (tList(struct, 1) as ThriftStruct[]).map((page) => ({
    offset: tNumber(page, 1) ?? 0,
    compressedSize: tNumber(page, 2) ?? 0,
    firstRow: tNumber(page, 3) ?? 0,
  }))
}

/** A `ColumnIndex`: each data page's min and max, plain-encoded. */
export function parseColumnIndex(bytes: Uint8Array): ColumnIndex {
  const { struct } = readThriftStruct(bytes)
  return {
    nullPages: tList(struct, 1) as boolean[],
    min: tList(struct, 2) as Uint8Array[],
    max: tList(struct, 3) as Uint8Array[],
  }
}

/** A plain-encoded statistic as a number (INT32, INT64 below 2^53, FLOAT, DOUBLE) or string (BYTE_ARRAY). */
export function statValue(bytes: Uint8Array, type: number): number | string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  switch (type) {
    case PhysicalType.INT32:
      return view.getInt32(0, true)
    case PhysicalType.INT64:
      return Number(view.getBigInt64(0, true))
    case PhysicalType.FLOAT:
      return view.getFloat32(0, true)
    case PhysicalType.DOUBLE:
      return view.getFloat64(0, true)
    case PhysicalType.BYTE_ARRAY:
      return new TextDecoder().decode(bytes)
    default:
      throw Error(`No statistic reader for Parquet type ${type}.`)
  }
}
