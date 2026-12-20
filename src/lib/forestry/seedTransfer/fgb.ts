/**
 * A small FlatGeobuf reader over HTTP byte ranges: the header, a bounding-box search of the packed
 * Hilbert R-tree, and the features it finds (attributes and polygon rings). Written from the
 * published format (https://flatgeobuf.org, `header.fbs`, `feature.fbs`, the packed R-tree layout),
 * not from the flatgeobuf package (BSD-2), which PGMaps does not depend on. Only what the CBST seed
 * transfer files need: no Z/M, curves or TINs. DOM-free: the byte source is passed in.
 */

/** Reads bytes `[start, end)` of the file. */
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

export interface Rect {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type FgbValue = string | number | boolean | null
export interface FgbFeature {
  properties: Record<string, FgbValue>
  /** Polygons as rings of [x, y]; the first ring of each polygon is its shell. Empty for non-areas. */
  polygons: [number, number][][][]
  /** The first coordinate, for point files. */
  point: [number, number] | null
}

export interface FgbColumn {
  name: string
  type: number
}
export interface FgbHeader {
  geometryType: number
  columns: FgbColumn[]
  featuresCount: number
  indexNodeSize: number
  /** Byte offset of the index, and of the first feature. */
  indexStart: number
  featuresStart: number
}

const MAGIC = [0x66, 0x67, 0x62]
const NODE_BYTES = 40
const decoder = new TextDecoder()

/** A flatbuffer table: reads its fields by slot through the vtable. */
class Table {
  constructor(
    readonly view: DataView,
    readonly pos: number,
  ) {}
  private field(slot: number): number {
    const vtable = this.pos - this.view.getInt32(this.pos, true)
    const vtableSize = this.view.getUint16(vtable, true)
    const at = 4 + slot * 2
    if (at >= vtableSize) return 0
    const offset = this.view.getUint16(vtable + at, true)
    return offset ? this.pos + offset : 0
  }
  private target(slot: number): number {
    const at = this.field(slot)
    return at ? at + this.view.getUint32(at, true) : 0
  }
  uint8(slot: number, fallback = 0) {
    const at = this.field(slot)
    return at ? this.view.getUint8(at) : fallback
  }
  uint16(slot: number, fallback = 0) {
    const at = this.field(slot)
    return at ? this.view.getUint16(at, true) : fallback
  }
  uint64(slot: number) {
    const at = this.field(slot)
    return at ? Number(this.view.getBigUint64(at, true)) : 0
  }
  string(slot: number): string | null {
    const at = this.target(slot)
    if (!at) return null
    const length = this.view.getUint32(at, true)
    return decoder.decode(new Uint8Array(this.view.buffer, this.view.byteOffset + at + 4, length))
  }
  /** A vector's element count and the byte offset of its first element (0 when absent). */
  vector(slot: number): { length: number; start: number } {
    const at = this.target(slot)
    return at ? { length: this.view.getUint32(at, true), start: at + 4 } : { length: 0, start: 0 }
  }
  tables(slot: number): Table[] {
    const { length, start } = this.vector(slot)
    return Array.from({ length }, (_, i) => {
      const element = start + i * 4
      return new Table(this.view, element + this.view.getUint32(element, true))
    })
  }
  doubles(slot: number): Float64Array {
    const { length, start } = this.vector(slot)
    const out = new Float64Array(length)
    for (let i = 0; i < length; i++) out[i] = this.view.getFloat64(start + i * 8, true)
    return out
  }
  uints(slot: number): Uint32Array {
    const { length, start } = this.vector(slot)
    const out = new Uint32Array(length)
    for (let i = 0; i < length; i++) out[i] = this.view.getUint32(start + i * 4, true)
    return out
  }
  table(slot: number): Table | null {
    const at = this.target(slot)
    return at ? new Table(this.view, at) : null
  }
}

/** The root table of a size-prefixed flatbuffer starting at `bytes[0]`. */
function sizePrefixedRoot(bytes: Uint8Array): Table {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const root = 4 + view.getUint32(4, true)
  return new Table(view, root)
}

function readColumns(table: Table): FgbColumn[] {
  return table.tables(7).map((column) => ({ name: column.string(0) ?? '', type: column.uint8(1) }))
}

/** Total index bytes and each level's [first, end) node range, root level last. */
export function levelBounds(featuresCount: number, nodeSize: number): [number, number][] {
  const counts = [featuresCount]
  let n = featuresCount
  do {
    n = Math.ceil(n / nodeSize)
    counts.push(n)
  } while (n !== 1)
  let end = counts.reduce((sum, count) => sum + count, 0)
  return counts.map((count) => {
    const bounds: [number, number] = [end - count, end]
    end -= count
    return bounds
  })
}

export async function readHeader(read: ReadRange): Promise<FgbHeader> {
  const lead = await read(0, 12)
  if (!MAGIC.every((byte, i) => lead[i] === byte) || lead[4] !== MAGIC[0])
    throw new Error('Not a FlatGeobuf file (bad magic bytes).')
  const headerSize = new DataView(lead.buffer, lead.byteOffset, lead.byteLength).getUint32(8, true)
  const bytes = await read(8, 12 + headerSize)
  const header = sizePrefixedRoot(bytes)
  const featuresCount = header.uint64(8)
  const indexNodeSize = header.uint16(9, 16)
  const indexStart = 12 + headerSize
  const indexBytes =
    indexNodeSize > 0 && featuresCount > 0
      ? levelBounds(featuresCount, indexNodeSize).reduce((sum, [a, b]) => sum + (b - a), 0) * NODE_BYTES
      : 0
  return {
    geometryType: header.uint8(2),
    columns: readColumns(header),
    featuresCount,
    indexNodeSize,
    indexStart,
    featuresStart: indexStart + indexBytes,
  }
}

const intersects = (view: DataView, at: number, rect: Rect) =>
  !(
    view.getFloat64(at + 16, true) < rect.minX ||
    view.getFloat64(at, true) > rect.maxX ||
    view.getFloat64(at + 24, true) < rect.minY ||
    view.getFloat64(at + 8, true) > rect.maxY
  )

/**
 * The features whose index boxes meet `rect`, as byte offsets from the first feature, in file
 * order. Each level is read only where the search goes: one range per contiguous run of nodes.
 */
export async function searchIndex(
  read: ReadRange,
  header: FgbHeader,
  rect: Rect,
  /** Node runs closer than this are read as one range: fewer requests for a few unused nodes. */
  gapNodes = 256,
): Promise<number[]> {
  if (header.indexNodeSize === 0) throw new Error('This FlatGeobuf file has no spatial index.')
  if (header.featuresCount === 0) return []
  const levels = levelBounds(header.featuresCount, header.indexNodeSize)
  const found: number[] = []
  // Node ranges to read at the current level, starting at the root.
  let ranges: [number, number][] = [[0, 1]]
  for (let level = levels.length - 1; level >= 0; level--) {
    const next: [number, number][] = []
    for (const [first, end] of mergeRanges(ranges, gapNodes)) {
      const bytes = await read(header.indexStart + first * NODE_BYTES, header.indexStart + end * NODE_BYTES)
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      for (let node = first; node < end; node++) {
        const at = (node - first) * NODE_BYTES
        if (!intersects(view, at, rect)) continue
        const offset = Number(view.getBigUint64(at + 32, true))
        if (level === 0) found.push(offset)
        else next.push([offset, Math.min(offset + header.indexNodeSize, levels[level - 1][1])])
      }
    }
    ranges = next
  }
  return found.sort((a, b) => a - b)
}

function mergeRanges(ranges: [number, number][], gap: number): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1] + gap) last[1] = Math.max(last[1], range[1])
    else merged.push([...range])
  }
  return merged
}

function readProperties(bytes: Uint8Array, columns: FgbColumn[]): Record<string, FgbValue> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: Record<string, FgbValue> = {}
  let at = 0
  while (at < bytes.length) {
    const column = columns[view.getUint16(at, true)]
    at += 2
    if (!column) throw new Error('FlatGeobuf feature names an unknown column.')
    let value: FgbValue
    switch (column.type) {
      case 0: value = view.getInt8(at); at += 1; break // prettier-ignore
      case 1: value = view.getUint8(at); at += 1; break // prettier-ignore
      case 2: value = view.getUint8(at) !== 0; at += 1; break // prettier-ignore
      case 3: value = view.getInt16(at, true); at += 2; break // prettier-ignore
      case 4: value = view.getUint16(at, true); at += 2; break // prettier-ignore
      case 5: value = view.getInt32(at, true); at += 4; break // prettier-ignore
      case 6: value = view.getUint32(at, true); at += 4; break // prettier-ignore
      case 7: value = Number(view.getBigInt64(at, true)); at += 8; break // prettier-ignore
      case 8: value = Number(view.getBigUint64(at, true)); at += 8; break // prettier-ignore
      case 9: value = view.getFloat32(at, true); at += 4; break // prettier-ignore
      case 10: value = view.getFloat64(at, true); at += 8; break // prettier-ignore
      case 11:
      case 12:
      case 13: {
        // prettier-ignore
        const length = view.getUint32(at, true)
        value = decoder.decode(bytes.subarray(at + 4, at + 4 + length))
        at += 4 + length
        break
      }
      default:
        throw new Error(`FlatGeobuf column type ${column.type} is not supported.`)
    }
    out[column.name] = value
  }
  return out
}

function rings(geometry: Table): [number, number][][] {
  const xy = geometry.doubles(1)
  const ends = geometry.uints(0)
  const bounds = ends.length ? Array.from(ends) : [xy.length / 2]
  let start = 0
  return bounds.map((end) => {
    const ring: [number, number][] = []
    for (let i = start; i < end; i++) ring.push([xy[i * 2], xy[i * 2 + 1]])
    start = end
    return ring
  })
}

/** One feature from its size-prefixed bytes. `geometryType` is the header's (0 = per feature). */
export function parseFeature(bytes: Uint8Array, header: Pick<FgbHeader, 'columns' | 'geometryType'>): FgbFeature {
  const feature = sizePrefixedRoot(bytes)
  const own = readColumns(feature)
  const columns = own.length ? own : header.columns
  const props = feature.vector(1)
  const properties = props.length
    ? readProperties(new Uint8Array(feature.view.buffer, feature.view.byteOffset + props.start, props.length), columns)
    : {}
  const geometry = feature.table(0)
  if (!geometry) return { properties, polygons: [], point: null }
  const type = header.geometryType || geometry.uint8(6)
  const xy = geometry.doubles(1)
  const point: [number, number] | null = xy.length >= 2 ? [xy[0], xy[1]] : null
  const polygons = type === 3 ? [rings(geometry)] : type === 6 ? geometry.tables(7).map((part) => rings(part)) : []
  return { properties, polygons, point }
}

/**
 * Features at the given offsets (from `searchIndex`), read in runs: features that sit close together
 * in the file (gaps under `maxGapBytes`) come in two range requests, the run up to its last
 * feature's size prefix and then the rest of that feature.
 */
export async function readFeatures(
  read: ReadRange,
  header: FgbHeader,
  offsets: readonly number[],
  maxGapBytes = 256 << 10,
): Promise<FgbFeature[]> {
  const out: FgbFeature[] = []
  const base = header.featuresStart
  let i = 0
  while (i < offsets.length) {
    let j = i
    while (j + 1 < offsets.length && offsets[j + 1] - offsets[j] <= maxGapBytes) j++
    const runStart = offsets[i]
    const head = await read(base + runStart, base + offsets[j] + 4)
    const lastSize = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(offsets[j] - runStart, true)
    const tail = await read(base + offsets[j] + 4, base + offsets[j] + 4 + lastSize)
    const bytes = new Uint8Array(head.length + tail.length)
    bytes.set(head)
    bytes.set(tail, head.length)
    const view = new DataView(bytes.buffer)
    for (let k = i; k <= j; k++) {
      const local = offsets[k] - runStart
      const size = view.getUint32(local, true) + 4
      if (local + size > bytes.length) throw new Error('FlatGeobuf feature runs past the bytes read.')
      out.push(parseFeature(bytes.subarray(local, local + size), header))
    }
    i = j + 1
  }
  return out
}

/** Header, search and features in one call. */
export async function queryFgb(read: ReadRange, rect: Rect): Promise<FgbFeature[]> {
  const header = await readHeader(read)
  return readFeatures(read, header, await searchIndex(read, header, rect))
}

/** Even-odd test over every ring of every polygon (holes included). */
export function pointInPolygons(polygons: [number, number][][][], x: number, y: number): boolean {
  let inside = false
  for (const polygon of polygons)
    for (const ring of polygon)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]
        const [xj, yj] = ring[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      }
  return inside
}
