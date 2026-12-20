/**
 * Reads a few rows of a Parquet file by byte ranges: the footer, a column chunk's page indexes, and
 * only the pages that hold the rows asked for (with their dictionary). Built for public files too
 * large to download whole, such as wet's per-segment discharge on S3 (`wetFlow.ts`). The byte reader
 * and decompressor are passed in; pure otherwise (no DOM or network access).
 */
import {
  footerLength,
  parseColumnIndex,
  parseFileMeta,
  parseOffsetIndex,
  statValue,
  type ColumnChunkMeta,
  type PageLocation,
  type ParquetMeta,
  type RowGroupMeta,
} from './parquetMeta'
import { readDataPage, readDictionaryPage, readPageHeader, type Decompress, type ParquetValue } from './parquetPages'

/** Bytes `[start, end)` of the file. */
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

export interface RangedParquet {
  size: number
  meta: ParquetMeta
  read: ReadRange
  decompress: Decompress
}

/** Most footers are a few tens of kilobytes; a larger one is read in a second request. */
export const TAIL_BYTES = 64 * 1024

export async function openParquet(size: number, read: ReadRange, decompress: Decompress): Promise<RangedParquet> {
  if (size < 12) throw Error('The file is too small to be Parquet.')
  const tailStart = Math.max(0, size - TAIL_BYTES)
  let tail = await read(tailStart, size)
  const length = footerLength(tail.subarray(tail.length - 8))
  if (length + 8 > size) throw Error('The Parquet footer is longer than the file.')
  if (length + 8 > tail.length) tail = await read(size - 8 - length, size)
  const footer = tail.subarray(tail.length - 8 - length, tail.length - 8)
  return { size, meta: parseFileMeta(footer), read, decompress }
}

function chunkOf(group: RowGroupMeta, column: string): ColumnChunkMeta {
  const chunk = group.columns.get(column)
  if (!chunk) throw Error(`The Parquet file has no column "${column}".`)
  return chunk
}

function maxDefinition(file: RangedParquet, column: string) {
  return file.meta.columns.find((c) => c.name === column)?.maxDefinitionLevel ?? 0
}

/** The data pages of a column chunk, from its offset index, or by walking its page headers when it has none. */
export async function pageLocations(file: RangedParquet, group: RowGroupMeta, column: string): Promise<PageLocation[]> {
  const chunk = chunkOf(group, column)
  if (chunk.offsetIndex) {
    const { offset, length } = chunk.offsetIndex
    return parseOffsetIndex(await file.read(offset, offset + length))
  }
  const start = chunk.dictionaryPageOffset ?? chunk.dataPageOffset
  const bytes = await file.read(start, start + chunk.totalCompressedSize)
  const pages: PageLocation[] = []
  let pos = 0,
    row = 0
  while (pos < bytes.length) {
    const header = readPageHeader(bytes, pos)
    const next = header.bodyStart + header.compressedSize
    if (header.type === 0 || header.type === 3) {
      const rows = header.dataV2 ? (header.dataV2.get(3) as number) : ((header.data?.get(1) as number) ?? 0)
      pages.push({ offset: start + pos, compressedSize: next - pos, firstRow: row })
      row += rows
    }
    pos = next
  }
  return pages
}

const dictionaries = new WeakMap<RangedParquet, Map<string, Promise<ParquetValue[] | null>>>()

/** A column chunk's dictionary, read once per opened file; null when it has none. */
function dictionaryOf(file: RangedParquet, group: RowGroupMeta, column: string, firstPage: number) {
  const chunk = chunkOf(group, column)
  let cache = dictionaries.get(file)
  if (!cache) dictionaries.set(file, (cache = new Map()))
  const key = `${group.firstRow}:${column}`
  let dictionary = cache.get(key)
  if (!dictionary) {
    const start = chunk.dictionaryPageOffset
    dictionary =
      start == null || start >= firstPage
        ? Promise.resolve(null)
        : file
            .read(start, firstPage)
            .then((bytes) => readDictionaryPage(bytes, chunk.type, chunk.codec, file.decompress))
    cache.set(key, dictionary)
  }
  return dictionary
}

/** Decodes pages `indices` of a column chunk; returns each page's rows. */
async function readPages(
  file: RangedParquet,
  group: RowGroupMeta,
  column: string,
  pages: PageLocation[],
  indices: number[],
): Promise<Map<number, ParquetValue[]>> {
  const chunk = chunkOf(group, column)
  const dictionary = await dictionaryOf(file, group, column, pages[0]?.offset ?? chunk.dataPageOffset)
  const out = new Map<number, ParquetValue[]>()
  await Promise.all(
    indices.map(async (i) => {
      const page = pages[i]
      const bytes = await file.read(page.offset, page.offset + page.compressedSize)
      out.set(
        i,
        await readDataPage(bytes, chunk.type, chunk.codec, maxDefinition(file, column), dictionary, file.decompress),
      )
    }),
  )
  return out
}

const pageRows = (pages: PageLocation[], i: number, group: RowGroupMeta) =>
  (i + 1 < pages.length ? pages[i + 1].firstRow : group.numRows) - pages[i].firstRow

/**
 * The rows of a row group (counted from the group's first row) where a numeric column equals
 * `value`. Pages whose column-index range leaves the value out are never read.
 */
export async function findRows(
  file: RangedParquet,
  group: RowGroupMeta,
  column: string,
  value: number,
): Promise<number[]> {
  const chunk = chunkOf(group, column)
  const pages = await pageLocations(file, group, column)
  let candidates = pages.map((_, i) => i)
  if (chunk.columnIndex) {
    const { offset, length } = chunk.columnIndex
    const index = parseColumnIndex(await file.read(offset, offset + length))
    candidates = candidates.filter((i) => {
      if (index.nullPages[i]) return false
      const lo = statValue(index.min[i], chunk.type),
        hi = statValue(index.max[i], chunk.type)
      return typeof lo === 'number' && typeof hi === 'number' ? lo <= value && value <= hi : true
    })
  }
  const read = await readPages(file, group, column, pages, candidates)
  const rows: number[] = []
  for (const i of candidates) {
    const values = read.get(i)!
    if (values.length !== pageRows(pages, i, group)) throw Error('A Parquet page held a different number of rows.')
    values.forEach((v, r) => {
      if (v === value) rows.push(pages[i].firstRow + r)
    })
  }
  return rows.sort((a, b) => a - b)
}

/** A column's values at `rows` (counted from the row group's first row), reading only their pages. */
export async function readRows(
  file: RangedParquet,
  group: RowGroupMeta,
  column: string,
  rows: number[],
): Promise<ParquetValue[]> {
  if (!rows.length) return []
  const pages = await pageLocations(file, group, column)
  const pageOf = (row: number) => {
    let lo = 0,
      hi = pages.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (pages[mid].firstRow <= row) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const wanted = rows.map(pageOf)
  const read = await readPages(file, group, column, pages, [...new Set(wanted)])
  return rows.map((row, k) => read.get(wanted[k])![row - pages[wanted[k]].firstRow] ?? null)
}

/** Row groups whose statistics for a column may hold `value` (all of them when a group has no statistics). */
export function rowGroupsHolding(meta: ParquetMeta, column: string, value: number | string): RowGroupMeta[] {
  return meta.rowGroups.filter((group) => {
    const chunk = group.columns.get(column)
    if (!chunk?.min || !chunk.max) return true
    const lo = statValue(chunk.min, chunk.type),
      hi = statValue(chunk.max, chunk.type)
    return lo <= value && value <= hi
  })
}
