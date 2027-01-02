import type { LazPerf } from 'laz-perf'
import { isMetricCrs } from '@/lib/geo/projectedCrs'
import { openPointReader } from '@/lib/lidar/pointReader'
import { pointCloudRecords, readPointCloudHeader, recordsCrs, type Vlr } from '@/lib/lidar/lasHeader'
import { inspectLas } from '@/lib/lidar/lasInspect'
import { sha256Hex } from '@/lib/sha256'
import { DEFAULT_LOCALE } from '@/lib/format'
import { extraDimensions, readExtra } from './dimensions'
import { groupFields } from './modelFields'
import { openCopc } from './detail/copc'
import {
  colourDepth,
  LOCAL_DRAW_LIMIT,
  LOCAL_PLOT,
  pieceOf,
  plotSize,
  recordColumns,
  recordOffsets,
  segmentId,
  selectRecords,
  type Frame,
  type LocalSource,
  type RecordFormat,
} from './detail/records'
import { pointTree, shuffle } from './detail/tree'
import type { DetailReader, Opened } from './detail/serve'
import { gridCoordinate, type Cloud } from '../cloud'

export { LOCAL_DRAW_LIMIT, LOCAL_PLOT }
/** An ordinary file has no index, so all of it is read and kept in memory. COPC has one and is read piece by piece. */
export const LOCAL_FILE_POINTS = 10_000_000
export const LOCAL_FILE_BYTES = 512 * 1024 * 1024
export interface FileOptions {
  normalized: boolean
  /** Offsets of the fields that hold tree IDs, verified against the file. Left out, its own names decide. */
  segments?: number[]
  /** The ID of returns outside every tree: 0 and negative numbers, unless 0 is a tree of its own. */
  groundId?: 0 | -1
}

/** GeoKeys and WKT can both survive a conversion. Do not silently use the
 * first horizontal CRS if a second one places the plot in a different zone. */
function checkProjection(records: Vlr[], epsg: number) {
  for (const record of records) {
    if (record.user !== 'LASF_Projection') continue
    const code = recordsCrs([record]).epsg
    if (code && code !== epsg)
      throw Error('Conflicting LAS coordinate systems. Verify the source CRS before importing.')
  }
}

/** The CRS records after the points, without reading the points between. */
async function extendedProjections(file: File, records: Uint8Array): Promise<Vlr[]> {
  const header = new DataView(records.buffer, records.byteOffset, records.byteLength)
  const found: Vlr[] = []
  let at = Number(header.getBigUint64(235, true))
  for (let left = Math.min(header.getUint32(243, true), 64); left > 0 && at + 60 <= file.size; left--) {
    const head = new DataView(await file.slice(at, at + 60).arrayBuffer())
    const size = Number(head.getBigUint64(20, true))
    const user = new TextDecoder().decode(new Uint8Array(head.buffer, 2, 16)).replace(/\0.*$/s, '')
    if (user === 'LASF_Projection' && size <= 1024 * 1024)
      found.push({
        user,
        record: head.getUint16(18, true),
        data: new Uint8Array(await file.slice(at + 60, at + 60 + size).arrayBuffer()),
      })
    at += 60 + size
  }
  return found
}

/** `bytes` is the size of the records once they are out of their compression. */
function checkBudget(points: number, bytes: number, fileBytes: number) {
  if (points > LOCAL_FILE_POINTS || Math.max(bytes, fileBytes) > LOCAL_FILE_BYTES)
    throw Error(
      points.toLocaleString(DEFAULT_LOCALE) +
        ' returns. An ordinary LAS or LAZ file is read whole here, up to 10 million returns and 512 MiB once decompressed. Convert it to COPC (.copc.laz), which opens at any size.',
    )
}

export async function describeFile(file: File) {
  const header = await inspectLas(file)
  if (!header.hasCRS)
    throw Error('This file has no embedded CRS. Assign the correct one with PDAL, then open it again.')
  if (!header.epsg || !isMetricCrs(header.epsg))
    throw Error('Choose a LAS or LAZ file with an embedded metre-based BC Albers or UTM coordinate system.')
  const prefix = new DataView(await file.slice(0, 227).arrayBuffer())
  const records = new Uint8Array(await file.slice(0, prefix.getUint32(96, true)).arrayBuffer())
  const full = readPointCloudHeader(records, { headerOnly: true })
  checkProjection(pointCloudRecords(records), header.epsg)
  if (!full.scale.every((x) => x > 0 && Number.isFinite(x)) || !full.offset.every(Number.isFinite))
    throw Error('Invalid LAS coordinate scale or offset.')
  if (!header.copc) checkBudget(full.points, full.points * full.pointLength, file.size)
  return { ...header, epsg: header.epsg, fields: extraDimensions(records, full), records, full }
}

export async function decodeLocal(file: File, options: FileOptions, createLaz: () => Promise<LazPerf>): Promise<Cloud> {
  return (await openLocal(file, options, createLaz)).cloud
}

/**
 * Use the restoration reader in a worker. Nothing is uploaded and no model is run on imported data. Above the draw limit
 * the overview is a sample, and the returns it left out can be read by where they are.
 */
export async function openLocal(file: File, options: FileOptions, createLaz: () => Promise<LazPerf>): Promise<Opened> {
  const details = await describeFile(file)
  const { epsg, fields, version, copc } = details
  const chosen = options.segments?.map((offset) => {
    const field = fields.find((d) => d.offset === offset)
    if (!field) throw Error('Choose attributes from this point file.')
    return field
  })
  const { models, others: extras } = groupFields(fields, chosen)
  const groundId = options.groundId ?? 0
  const source: LocalSource = { name: file.name, epsg, normalized: options.normalized }
  const { pointFormat: format, pointLength, scale, offset, points } = details.full
  const record: RecordFormat = { format, pointLength, scale, offset, models, extras, groundId }
  if (copc) {
    checkProjection(await extendedProjections(file, details.records), epsg)
    return openCopc(file, details.records, record, source, await createLaz())
  }
  const bytes = await file.arrayBuffer()
  // LAS 1.4 can append WKT in an extended VLR after the point records.
  if (version === '1.4' && new DataView(bytes).getUint32(243, true)) checkProjection(pointCloudRecords(bytes), epsg)
  const hash = await sha256Hex(bytes)
  const reader = await openPointReader(new Uint8Array(bytes), createLaz)
  try {
    const offsets = recordOffsets(format)
    const capacity = Math.min(points, LOCAL_DRAW_LIMIT)
    const columns = recordColumns(record, capacity)
    const sampled = points > capacity
    /** Source rows in the overview's slots, and all others that are not withheld. */
    const slots = new Uint32Array(sampled ? capacity : 0)
    const rest = new Uint32Array(points - capacity)
    // An uncompressed file is its own store. Records that were compressed are kept as they come out.
    const store =
      sampled && reader.header.compressed
        ? new Uint8Array(points * pointLength)
        : sampled
          ? new Uint8Array(bytes)
          : null
    const storeStart = reader.header.compressed ? 0 : reader.header.pointOffset
    let rgbMask = 0,
      kept = 0,
      left = 0,
      seed = 19870123
    let west = Infinity,
      east = -Infinity,
      south = Infinity,
      north = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity
    // Reservoir sampling is reproducible and avoids aliasing on repeating scan-line patterns.
    reader.scan((p, view, at, row) => {
      if (p.withheld) return
      if (!Number.isFinite(p.x + p.y + p.z)) throw Error('Non-finite coordinate in LAS data.')
      west = Math.min(west, p.x)
      east = Math.max(east, p.x)
      south = Math.min(south, p.y)
      north = Math.max(north, p.y)
      minZ = Math.min(minZ, p.z)
      maxZ = Math.max(maxZ, p.z)
      if (store && reader.header.compressed)
        store.set(new Uint8Array(view.buffer, view.byteOffset + at, pointLength), row * pointLength)
      // Infer colour depth over all non-withheld rows, even those discarded
      // by the reservoir. A zero low byte throughout indicates RGB × 256.
      if (offsets.rgb) for (let k = 0; k < 3; k++) rgbMask |= view.getUint16(at + offsets.rgb + 2 * k, true)
      let i = kept++
      if (i >= capacity) {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        i = Math.floor(((seed >>> 0) * kept) / 4294967296)
        if (i >= capacity) {
          // A wrong field should fail here, not when its part of the file loads on zoom.
          for (const { instance } of models) segmentId(readExtra(view, at, instance), groundId, instance.name)
          rest[left++] = row
          return
        }
        rest[left++] = slots[i]
      }
      if (sampled) slots[i] = row
      columns.put(i, row, p, view, at)
    })
    const n = Math.min(kept, capacity)
    if (!n) throw Error('All points in this file are withheld.')
    const size = plotSize(east - west, north - south, minZ, maxZ)
    const originZ = options.normalized ? 0 : minZ
    const colour = offsets.rgb ? colourDepth(rgbMask) : undefined
    const frame: Frame = {
      origin: [west, south],
      originZ,
      normalized: options.normalized,
      rgbDivisor: colour?.divisor ?? 1,
    }
    const cloud: Cloud = {
      id: LOCAL_PLOT,
      label: file.name,
      origin: frame.origin,
      size,
      crs: epsg,
      source: hash,
      sourceCount: points,
      heightRange: [minZ - originZ, maxZ - originZ],
      ...columns.finish(n, frame),
      local: {
        normalized: options.normalized,
        originZ,
        format,
        withheld: points - kept,
        segments: models.length > 0,
        rgbBits: colour?.bits,
      },
    }
    if (!store || !left) return { cloud }
    return { cloud, detail: storedDetail(cloud, record, frame, store, storeStart, rest.subarray(0, left)) }
  } finally {
    reader.dispose()
  }
}

/** A point record takes half the memory of the explorer's columns, so nodes become columns only when they are read. */
function storedDetail(
  cloud: Cloud,
  record: RecordFormat,
  frame: Frame,
  store: Uint8Array,
  start: number,
  rows: Uint32Array,
): DetailReader {
  const view = new DataView(store.buffer, store.byteOffset, store.byteLength)
  const { pointLength, scale, offset } = record
  const zero = [...frame.origin, frame.originZ]
  const nodes = pointTree(shuffle(rows), (row, into) => {
    const at = start + row * pointLength
    for (let axis = 0; axis < 3; axis++)
      into[axis] = gridCoordinate(view.getInt32(at + 4 * axis, true) * scale[axis] + offset[axis] - zero[axis])
  })
  return {
    nodes: nodes.map(({ box, count, depth, parent }) => ({ box, count, depth, parent })),
    count: rows.length,
    read: (index) => {
      const { start: first, count } = nodes[index]
      return pieceOf(cloud, selectRecords(record, view, rows.subarray(first, first + count), frame, start))
    },
  }
}
