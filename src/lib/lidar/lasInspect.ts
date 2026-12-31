/**
 * A LAS or LAZ file's header, VLRs and LAS 1.4 extended VLRs, read in bounded slices: never the
 * points. What Import & data, the chunked reader (`largeLaz.ts`), the LiDAR coverage page's
 * measuring and LAZ to LAS conversion need to plan a read: version, point count and format, whether
 * it is compressed or COPC, and its CRS records. Moved from Import & data's `las.ts`.
 *
 * No DOM and no network: the file is any `ChunkedFile`.
 */
import { pointCloudRecords, readPointCloudHeader, recordsCrs, type Vlr } from './lasHeader'

const checkAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Import cancelled', 'AbortError')
}

export interface LasHeader {
  version: string
  points: number
  copc: boolean
  compressed: boolean
  format: number
  hasCRS: boolean
  epsg: number | null
  verticalEpsg?: number | null
  /** CRS records (GeoKeys or WKT) from the VLRs or LAS 1.4 extended VLRs, for files rewritten from this one. */
  crsRecords: Vlr[]
}
/** Local file slices or a checked HTTP byte-range reader. No access to a whole-file read. */
export interface LasSlices {
  size: number
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> }
}
export interface InspectedLas extends LasHeader {
  min: [number, number, number]
  max: [number, number, number]
  verticalEpsg: number | null
  originalRow: boolean
}
// LAS 1.4 Extra Bytes descriptors have 192 bytes each. Type 5 is an unsigned 32-bit integer.
function hasOriginalRow(records: Vlr[]) {
  const decoder = new TextDecoder()
  return records.some((v) => {
    if (v.user !== 'LASF_Spec' || v.record !== 4 || v.data.length % 192 !== 0) return false
    for (let i = 0; i < v.data.length; i += 192) {
      if (
        v.data[i + 2] === 5 &&
        decoder.decode(v.data.subarray(i + 4, i + 36)).replace(/\0.*$/s, '') === 'original_row'
      ) {
        // copc.js applies enabled scale and offset fields before exposing the row number.
        // Accept explicit identity values, and ignore fields whose option bit is clear.
        const options = v.data[i + 3]
        const row = new DataView(v.data.buffer, v.data.byteOffset + i, 192)
        return (
          (!(options & 8) || row.getFloat64(112, true) === 1) && (!(options & 16) || row.getFloat64(136, true) === 0)
        )
      }
    }
    return false
  })
}
const MAX_METADATA = 16 * 1024 * 1024
const isCrsRecord = (v: Vlr) => v.user === 'LASF_Projection' && (v.record === 34735 || v.record === 2112)
/** Header, VLRs and LAS 1.4 extended VLRs read in bounded slices, parsed by the shared LAS reader. */
export async function inspectLas(file: LasSlices, signal?: AbortSignal): Promise<InspectedLas> {
  checkAborted(signal)
  const prefix = new Uint8Array(await file.slice(0, 375).arrayBuffer())
  if (prefix.length < 227 || new TextDecoder().decode(prefix.subarray(0, 4)) !== 'LASF')
    throw Error('This is not a complete LAS/LAZ file. Restore archive parts before importing.')
  const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength)
  const headerSize = view.getUint16(94, true),
    offset = view.getUint32(96, true)
  if (headerSize < 227 || offset < headerSize || offset > file.size || offset > MAX_METADATA)
    throw Error('Invalid LAS header or truncated point data')
  checkAborted(signal)
  const metadata = new Uint8Array(await file.slice(0, offset).arrayBuffer())
  checkAborted(signal)
  const header = readPointCloudHeader(metadata, { headerOnly: true })
  if (header.points <= 0) throw Error('LAS file has no usable point records')
  const records = pointCloudRecords(metadata)
  if (header.version === '1.4') {
    const meta = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength)
    let evlrAt = Number(meta.getBigUint64(235, true))
    const count = meta.getUint32(243, true)
    if (!Number.isSafeInteger(evlrAt) || count > 64)
      throw Error('Unsupported LAS extended metadata; normalize it with PDAL before importing')
    for (let i = 0; i < count && !records.some(isCrsRecord); i++) {
      checkAborted(signal)
      if (!evlrAt || evlrAt + 60 > file.size) throw Error('Truncated LAS extended metadata')
      const head = new Uint8Array(await file.slice(evlrAt, evlrAt + 60).arrayBuffer())
      if (head.length < 60) throw Error('Truncated LAS extended metadata')
      const evlr = new DataView(head.buffer, head.byteOffset, head.byteLength)
      const size = Number(evlr.getBigUint64(20, true))
      if (!Number.isSafeInteger(size) || evlrAt + 60 + size > file.size)
        throw Error('Invalid LAS extended metadata length')
      const record: Vlr = {
        user: new TextDecoder().decode(head.subarray(2, 18)).replace(/\0.*$/s, ''),
        record: evlr.getUint16(18, true),
        data: new Uint8Array(),
      }
      if (isCrsRecord(record) && size > 0 && size <= MAX_METADATA)
        record.data = new Uint8Array(await file.slice(evlrAt + 60, evlrAt + 60 + size).arrayBuffer())
      records.push(record)
      evlrAt += 60 + size
    }
  }
  const copc = records.some((v) => v.user === 'copc' && v.record === 1)
  const crs = recordsCrs(records)
  const hasCRS = crs.epsg !== null || records.some((v) => isCrsRecord(v) && v.data.byteLength > 0)
  if (!header.compressed && offset + header.points * header.pointLength > file.size)
    throw Error('Truncated LAS point records')
  return {
    version: header.version,
    points: header.points,
    copc,
    hasCRS,
    format: header.pointFormat,
    compressed: header.compressed,
    epsg: crs.epsg,
    verticalEpsg: crs.verticalEpsg,
    min: header.min,
    max: header.max,
    originalRow: hasOriginalRow(records),
    crsRecords: records.filter(
      (v) => isCrsRecord(v) || (v.user === 'LASF_Projection' && (v.record === 34736 || v.record === 34737)),
    ),
  }
}
