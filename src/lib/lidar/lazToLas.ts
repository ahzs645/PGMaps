/**
 * LAZ to LAS: the same points, header, CRS and extended records, uncompressed, for software that
 * reads LAS only. A BC 1:2,500 tile is 0.3–2.8 GB compressed and 3–5 GB as LAS, past what a browser
 * can hold, so the conversion is streamed: this file builds the LAS's header and its extended
 * records, and `lazToLasRun.ts` decodes the points chunk by chunk in workers and writes each batch
 * to disk in order (`streamLargeLaz`).
 *
 * The output keeps every point in file order with its own record bytes (LASzip restores them
 * exactly), the source's header (version, counts, extent, scale and offset, GPS time type), every VLR
 * but LASzip's, and every extended VLR. Only what describes the compression changes: the point
 * format's compression bits, the offset to the points, the VLR count and where the extended VLRs
 * start.
 *
 * No DOM and no network: the file is any `ChunkedFile`.
 */
import { LASZIP_RECORD, LASZIP_USER } from './lazChunkTable'
import { rawVlrs, type ChunkedFile, type LargeLazPlan } from './largeLaz'

/** The software the written header names. */
const SOFTWARE = 'PGMaps LAZ to LAS'

const isLaszip = (user: string, record: number) => user === LASZIP_USER && record === LASZIP_RECORD

/**
 * The LAS 1.4 extended VLRs after a file's points, less LASzip's: as raw bytes, ready to write after
 * the uncompressed points, and how many. Empty for an earlier version or a file with none.
 */
export async function extendedRecords(
  file: ChunkedFile,
  plan: LargeLazPlan,
): Promise<{ bytes: Uint8Array; count: number }> {
  const { metadata } = plan
  const view = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength)
  const minor = metadata[25]
  if (metadata[24] !== 1 || minor < 4 || metadata.byteLength < 247) return { bytes: new Uint8Array(), count: 0 }
  let at = Number(view.getBigUint64(235, true))
  const count = view.getUint32(243, true)
  if (!count || !at) return { bytes: new Uint8Array(), count: 0 }
  if (!Number.isSafeInteger(at) || count > 64) throw Error('Unsupported LAS extended metadata.')
  const kept: Uint8Array[] = []
  for (let i = 0; i < count; i++) {
    if (at + 60 > file.size) throw Error('Truncated LAS extended metadata.')
    const head = new Uint8Array(await file.slice(at, at + 60).arrayBuffer())
    const record = new DataView(head.buffer)
    const size = Number(record.getBigUint64(20, true))
    if (!Number.isSafeInteger(size) || at + 60 + size > file.size) throw Error('Invalid LAS extended metadata length.')
    const user = new TextDecoder().decode(head.subarray(2, 18)).replace(/\0.*$/s, '')
    if (!isLaszip(user, record.getUint16(18, true)))
      kept.push(new Uint8Array(await file.slice(at, at + 60 + size).arrayBuffer()))
    at += 60 + size
  }
  const bytes = new Uint8Array(kept.reduce((n, b) => n + b.byteLength, 0))
  let offset = 0
  for (const b of kept) {
    bytes.set(b, offset)
    offset += b.byteLength
  }
  return { bytes, count: kept.length }
}

/**
 * The LAS header and VLRs for `plan`'s points written uncompressed: the source header, its VLRs but
 * LASzip's (and COPC's, whose hierarchy no longer applies), the point format without its compression
 * bits, and, for LAS 1.4, the extended records starting right after the points.
 */
export function convertedLasPrefix(plan: LargeLazPlan, extended: { count: number }): Uint8Array {
  const { header, metadata } = plan
  const source = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength)
  const headerSize = source.getUint16(94, true)
  const vlrs = rawVlrs(metadata)
    .filter((v) => !isLaszip(v.user, v.record) && v.user !== 'copc')
    .map((v) => v.raw)
  const pointOffset = headerSize + vlrs.reduce((n, v) => n + v.byteLength, 0)
  const out = new Uint8Array(pointOffset)
  out.set(metadata.subarray(0, headerSize))
  let at = headerSize
  for (const v of vlrs) {
    out.set(v, at)
    at += v.byteLength
  }
  const view = new DataView(out.buffer)
  out[104] = header.pointFormat
  view.setUint32(96, pointOffset, true)
  view.setUint32(100, vlrs.length, true)
  out.fill(0, 58, 90)
  out.set(new TextEncoder().encode(SOFTWARE).subarray(0, 32), 58)
  if (headerSize >= 247 && out[24] === 1 && out[25] >= 4) {
    const end = pointOffset + header.points * header.pointLength
    view.setBigUint64(235, extended.count ? BigInt(end) : 0n, true)
    view.setUint32(243, extended.count, true)
  }
  return out
}

/** The LAS file's size: header and VLRs, the points uncompressed, the extended records. */
export const convertedLasBytes = (prefix: Uint8Array, plan: LargeLazPlan, extended: Uint8Array) =>
  prefix.byteLength + plan.header.points * plan.header.pointLength + extended.byteLength

/** `tile.laz` → `tile.las`; `tile.copc.laz` → `tile.las`. */
export const lasName = (name: string) => name.replace(/(\.copc)?\.laz$/i, '') + '.las'
