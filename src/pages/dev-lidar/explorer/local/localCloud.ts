import type { LazPerf } from 'laz-perf'
import { isMetricCrs } from '@/lib/geo/projectedCrs'
import { openPointReader } from '@/lib/lidar/pointReader'
import { pointCloudRecords, readPointCloudHeader, recordsCrs } from '@/lib/lidar/lasHeader'
import { checkLasBudget, inspectLas } from '../../imports/las'
import { sha256Hex } from '@/lib/sha256'
import { extraDimensions, readExtra } from './dimensions'
import { gridCoordinate, type Cloud } from '../cloud'

export const LOCAL_PLOT = 'local'
export const LOCAL_DRAW_LIMIT = 250000
export interface FileOptions {
  normalized: boolean
  /** Optional scalar Extra Bytes field offsets, verified against the local file. */
  segment?: number
  noTree?: number
  extra?: number
}

/** GeoKeys and WKT can both survive a conversion. Do not silently use the
 * first horizontal CRS if a second one places the plot in a different zone. */
function checkProjection(records: Uint8Array | ArrayBuffer, epsg: number) {
  for (const record of pointCloudRecords(records)) {
    if (record.user !== 'LASF_Projection') continue
    const code = recordsCrs([record]).epsg
    if (code && code !== epsg)
      throw Error('Conflicting LAS coordinate systems. Verify the source CRS before importing.')
  }
}

export async function describeFile(file: File) {
  const header = await inspectLas(file)
  if (header.copc) throw Error('For a COPC cloud, choose Import & data to stream the source.')
  checkLasBudget(header, file.size)
  if (!header.epsg || !isMetricCrs(header.epsg))
    throw Error('Choose a LAS or LAZ file with an embedded metre-based BC Albers or UTM coordinate system.')
  const prefix = new DataView(await file.slice(0, 227).arrayBuffer())
  const records = new Uint8Array(await file.slice(0, prefix.getUint32(96, true)).arrayBuffer())
  const full = readPointCloudHeader(records, { headerOnly: true })
  checkProjection(records, header.epsg)
  if (!full.scale.every((x) => x > 0 && Number.isFinite(x)) || !full.offset.every(Number.isFinite))
    throw Error('Invalid LAS coordinate scale or offset.')
  return { ...header, epsg: header.epsg, fields: extraDimensions(records, full) }
}

/** Use the restoration reader in a worker. Nothing is uploaded and no model is run on imported data. */
export async function decodeLocal(file: File, options: FileOptions, createLaz: () => Promise<LazPerf>): Promise<Cloud> {
  const { epsg, fields, version } = await describeFile(file)
  const segment = fields.find((d) => d.offset === options.segment),
    extra = fields.find((d) => d.offset === options.extra)
  if ((options.segment !== undefined && !segment) || (options.extra !== undefined && !extra))
    throw Error('Choose attributes from this point file.')
  const bytes = await file.arrayBuffer()
  // LAS 1.4 can append WKT in an extended VLR after the point records.
  if (version === '1.4' && new DataView(bytes).getUint32(243, true)) checkProjection(bytes, epsg)
  const hash = await sha256Hex(bytes)
  const reader = await openPointReader(new Uint8Array(bytes), createLaz)
  try {
    const { points, pointFormat: format } = reader.header
    const modern = format >= 6
    const rgbOffset =
      format === 2 ? 20 : format === 3 || format === 5 ? 28 : format === 7 || format === 8 || format === 10 ? 30 : 0
    const gpsOffset = modern ? 22 : format !== 0 && format !== 2 ? 20 : 0
    const capacity = Math.min(points, LOCAL_DRAW_LIMIT)
    const xyz = new Float64Array(3 * capacity),
      ids = new Uint32Array(capacity)
    const colour = rgbOffset ? new Uint16Array(capacity * 3) : undefined
    const infrared = format === 8 || format === 10 ? new Uint16Array(capacity) : undefined
    const gpsTime = gpsOffset ? new Float64Array(capacity) : undefined
    const extraValues = extra ? new Float64Array(capacity) : undefined
    const classification = new Uint8Array(capacity),
      intensity = new Uint16Array(capacity)
    const userData = new Uint8Array(capacity)
    const classificationFlags = new Uint8Array(capacity)
    const pointSource = new Uint16Array(capacity),
      scanAngle = new Float32Array(capacity)
    const returnNumber = new Uint8Array(capacity),
      numberOfReturns = new Uint8Array(capacity)
    const instance = new Int32Array(capacity).fill(-1)
    let rgbMask = 0,
      kept = 0,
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
      let i = kept++
      if (i >= capacity) {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        i = Math.floor(((seed >>> 0) * kept) / 4294967296)
      }
      // Infer colour depth over all non-withheld rows, even those discarded
      // by the reservoir. A zero low byte throughout indicates RGB × 256.
      if (colour)
        for (let k = 0; k < 3; k++) {
          const value = view.getUint16(at + rgbOffset + 2 * k, true)
          rgbMask |= value
          if (i < capacity) colour[3 * i + k] = value
        }
      if (i >= capacity) return
      ids[i] = row
      xyz[3 * i] = p.x
      xyz[3 * i + 1] = p.y
      xyz[3 * i + 2] = p.z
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
      if (gpsTime) gpsTime[i] = view.getFloat64(at + gpsOffset, true)
      if (infrared) infrared[i] = view.getUint16(at + 36, true)
      if (extraValues && extra) extraValues[i] = readExtra(view, at, extra)
      if (segment) {
        const id = readExtra(view, at, segment)
        if (Number.isFinite(id) && id !== options.noTree && (!Number.isInteger(id) || id < 0 || id > 0x7fffffff))
          throw Error('Segment IDs must be non-negative 32-bit integers or your chosen unassigned value.')
        instance[i] = Number.isFinite(id) && id !== options.noTree ? id : -1
      }
    })
    const n = Math.min(kept, capacity)
    if (!n) throw Error('All points in this file are withheld.')
    const size = Math.max(1, Math.ceil(Math.max(east - west, north - south)))
    if (size > 100000 || Math.max(Math.abs(minZ), Math.abs(maxZ)) > 100000)
      throw Error('Check source units or use a smaller metre-based crop.')
    const originZ = options.normalized ? 0 : minZ
    const positions = new Float32Array(n * 3)
    const xy = new Float64Array(n * 2)
    const elevation = options.normalized ? undefined : new Float64Array(n)
    for (let i = 0; i < n; i++) {
      xy[2 * i] = xyz[3 * i] - west
      xy[2 * i + 1] = xyz[3 * i + 1] - south
      positions[3 * i] = gridCoordinate(xy[i * 2])
      positions[3 * i + 1] = gridCoordinate(xy[2 * i + 1])
      positions[3 * i + 2] = gridCoordinate(xyz[3 * i + 2] - originZ)
      if (elevation) elevation[i] = xyz[3 * i + 2]
    }
    const rgbBits = colour ? (rgbMask > 255 ? 16 : 8) : undefined
    const divisor = rgbBits === 16 ? (rgbMask & 255 ? 257 : 256) : 1
    const rgb = colour ? Uint8Array.from(colour.subarray(0, 3 * n), (v) => Math.round(v / divisor)) : undefined
    return {
      id: LOCAL_PLOT,
      label: file.name,
      origin: [west, south],
      size,
      crs: epsg,
      source: hash,
      sourceCount: points,
      ids: ids.subarray(0, n),
      positions,
      xy,
      heightRange: [minZ - originZ, maxZ - originZ],
      elevation,
      rgb,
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
      models: [{ id: 'source', label: segment?.name ?? 'Source', instance: instance.subarray(0, n) }],
      local: {
        normalized: options.normalized,
        originZ,
        format,
        withheld: points - kept,
        segments: !!segment,
        rgbBits,
        derivedName: extra?.name,
      },
    }
  } finally {
    reader.dispose()
  }
}
