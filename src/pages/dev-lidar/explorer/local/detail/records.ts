/** LAS point records as they lie in memory, and the explorer's columns made from any selection of them. */
import type { ReturnPoint } from '@/lib/lidar/pointReader'
import { gridCoordinate, type Cloud } from '../../cloud'
import { readExtra, type ExtraDimension } from '../dimensions'

export const LOCAL_PLOT = 'local'
export const LOCAL_DRAW_LIMIT = 250000

/** What stays the same for every part of a file. */
export interface LocalSource {
  name: string
  epsg: number
  normalized: boolean
  segment?: ExtraDimension
  extra?: ExtraDimension
}

export interface RecordFormat {
  format: number
  pointLength: number
  scale: readonly number[]
  offset: readonly number[]
  segment?: ExtraDimension
  noTree?: number
  extra?: ExtraDimension
}

/** What every part of one file shares, so that colours and filters made for its overview hold for the rest. */
export interface Frame {
  origin: [number, number]
  originZ: number
  normalized: boolean
  rgbDivisor: 1 | 256 | 257
}

/** Byte offsets that depend on the point format. Zero where the format has no such field. */
export function recordOffsets(format: number) {
  const modern = format >= 6
  return {
    modern,
    rgb: format === 2 ? 20 : format === 3 || format === 5 ? 28 : format === 7 || format === 8 || format === 10 ? 30 : 0,
    gps: modern ? 22 : format !== 0 && format !== 2 ? 20 : 0,
    infrared: format === 8 || format === 10 ? 36 : 0,
  }
}

export const withheld = (view: DataView, at: number, format: number) =>
  (view.getUint8(at + 15) & (format >= 6 ? 4 : 128)) !== 0

/** Whether a file's colours fill 8 or 16 bits, from every value's bits joined. A zero low byte means value × 256. */
export const colourDepth = (mask: number) =>
  mask > 255
    ? { bits: 16 as const, divisor: mask & 255 ? (257 as const) : (256 as const) }
    : { bits: 8 as const, divisor: 1 as const }

export type Columns = Pick<
  Cloud,
  | 'ids'
  | 'positions'
  | 'xy'
  | 'elevation'
  | 'rgb'
  | 'intensity'
  | 'classification'
  | 'classificationFlags'
  | 'returnNumber'
  | 'numberOfReturns'
  | 'gpsTime'
  | 'userData'
  | 'pointSource'
  | 'scanAngle'
  | 'infrared'
  | 'extra'
> & { instance: Int32Array<ArrayBuffer> }

/** Columns filled row by row in any order. The frame is known only after the last row, so it comes at the end. */
export function recordColumns(record: RecordFormat, capacity: number) {
  const { format, segment, noTree, extra } = record
  const { modern, rgb, gps, infrared: nir } = recordOffsets(format)
  const xyz = new Float64Array(3 * capacity),
    ids = new Uint32Array(capacity)
  const colour = rgb ? new Uint16Array(capacity * 3) : undefined
  const infrared = nir ? new Uint16Array(capacity) : undefined
  const gpsTime = gps ? new Float64Array(capacity) : undefined
  const extraValues = extra ? new Float64Array(capacity) : undefined
  const classification = new Uint8Array(capacity),
    intensity = new Uint16Array(capacity),
    userData = new Uint8Array(capacity),
    classificationFlags = new Uint8Array(capacity),
    pointSource = new Uint16Array(capacity),
    scanAngle = new Float32Array(capacity),
    returnNumber = new Uint8Array(capacity),
    numberOfReturns = new Uint8Array(capacity)
  const instance = new Int32Array(capacity).fill(-1)
  return {
    put(i: number, id: number, p: Pick<ReturnPoint, 'x' | 'y' | 'z' | 'classification'>, view: DataView, at: number) {
      ids[i] = id
      xyz[3 * i] = p.x
      xyz[3 * i + 1] = p.y
      xyz[3 * i + 2] = p.z
      if (colour) for (let k = 0; k < 3; k++) colour[3 * i + k] = view.getUint16(at + rgb + 2 * k, true)
      classification[i] = p.classification
      const flags = view.getUint8(at + 15)
      classificationFlags[i] = modern ? flags & 15 : flags >>> 5
      intensity[i] = view.getUint16(at + 12, true)
      const pulse = view.getUint8(at + 14)
      returnNumber[i] = pulse & (modern ? 15 : 7)
      numberOfReturns[i] = modern ? pulse >> 4 : (pulse >> 3) & 7
      userData[i] = view.getUint8(at + 17)
      pointSource[i] = view.getUint16(at + (modern ? 20 : 18), true)
      scanAngle[i] = modern ? view.getInt16(at + 18, true) * 0.006 : view.getInt8(at + 16)
      if (gpsTime) gpsTime[i] = view.getFloat64(at + gps, true)
      if (infrared) infrared[i] = view.getUint16(at + nir, true)
      if (extraValues && extra) extraValues[i] = readExtra(view, at, extra)
      if (segment) instance[i] = segmentId(readExtra(view, at, segment), noTree)
    },
    finish(n: number, { origin, originZ, normalized, rgbDivisor }: Frame): Columns {
      const positions = new Float32Array(n * 3)
      const xy = new Float64Array(n * 2)
      const elevation = normalized ? undefined : new Float64Array(n)
      for (let i = 0; i < n; i++) {
        xy[2 * i] = xyz[3 * i] - origin[0]
        xy[2 * i + 1] = xyz[3 * i + 1] - origin[1]
        positions[3 * i] = gridCoordinate(xy[i * 2])
        positions[3 * i + 1] = gridCoordinate(xy[2 * i + 1])
        positions[3 * i + 2] = gridCoordinate(xyz[3 * i + 2] - originZ)
        if (elevation) elevation[i] = xyz[3 * i + 2]
      }
      return {
        ids: ids.subarray(0, n),
        positions,
        xy,
        elevation,
        rgb: colour && Uint8Array.from(colour.subarray(0, 3 * n), (v) => Math.min(255, Math.round(v / rgbDivisor))),
        intensity: intensity.subarray(0, n),
        classification: classification.subarray(0, n),
        returnNumber: returnNumber.subarray(0, n),
        numberOfReturns: numberOfReturns.subarray(0, n),
        gpsTime: gpsTime?.subarray(0, n),
        userData: userData.subarray(0, n),
        classificationFlags: classificationFlags.subarray(0, n),
        pointSource: pointSource.subarray(0, n),
        scanAngle: scanAngle.subarray(0, n),
        infrared: infrared?.subarray(0, n),
        extra: extraValues?.subarray(0, n),
        instance: instance.subarray(0, n),
      }
    },
  }
}

/** Square side in whole metres, once the numbers are plausible for a plot in metres. */
export function plotSize(width: number, depth: number, minZ: number, maxZ: number) {
  const size = Math.max(1, Math.ceil(Math.max(width, depth)))
  if (!(size <= 100000) || Math.max(Math.abs(minZ), Math.abs(maxZ)) > 100000)
    throw Error('Check source units or use a smaller metre-based crop.')
  return size
}

export function segmentId(id: number, noTree?: number) {
  if (!Number.isFinite(id) || id === noTree) return -1
  if (!Number.isInteger(id) || id < 0 || id > 0x7fffffff)
    throw Error('Segment IDs must be non-negative 32-bit integers or your chosen unassigned value.')
  return id
}

/** Read records in the order given. `id` names a row, which is its number in the file unless told otherwise. */
export function selectRecords(
  record: RecordFormat,
  view: DataView,
  rows: ArrayLike<number>,
  frame: Frame,
  start: number,
  id: (row: number) => number = (row) => row,
) {
  const { format, pointLength, scale, offset } = record
  const legacy = format < 6
  const columns = recordColumns(record, rows.length)
  let n = 0
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      at = start + row * pointLength
    if (withheld(view, at, format)) continue
    columns.put(
      n++,
      id(row),
      {
        x: view.getInt32(at, true) * scale[0] + offset[0],
        y: view.getInt32(at + 4, true) * scale[1] + offset[1],
        z: view.getInt32(at + 8, true) * scale[2] + offset[2],
        classification: legacy ? view.getUint8(at + 15) & 31 : view.getUint8(at + 16),
      },
      view,
      at,
    )
  }
  return columns.finish(n, frame)
}

/** Columns in the place of the overview's own. Everything that describes the file stays as it is. */
export function pieceOf(overview: Cloud, { instance, ...columns }: Columns): Cloud {
  const [model] = overview.models
  return { ...overview, ...columns, models: [{ id: model.id, label: model.label, instance }] }
}
