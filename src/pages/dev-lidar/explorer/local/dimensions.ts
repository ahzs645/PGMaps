import { LAS_POINT_LENGTHS, pointCloudRecords, type PointCloudHeader } from '@/lib/lidar/lasHeader'

export interface ExtraDimension {
  name: string
  offset: number
  type: number
  scale: number
  shift: number
  noData?: number
}

const lengths = [0, 1, 1, 2, 2, 4, 4, 8, 8, 4, 8]
function raw(data: DataView, at: number, type: number) {
  switch (type) {
    case 1:
      return data.getUint8(at)
    case 2:
      return data.getInt8(at)
    case 3:
      return data.getUint16(at, true)
    case 4:
      return data.getInt16(at, true)
    case 5:
      return data.getUint32(at, true)
    case 6:
      return data.getInt32(at, true)
    case 7:
    case 8: {
      const value = Number(type === 7 ? data.getBigUint64(at, true) : data.getBigInt64(at, true))
      return Number.isSafeInteger(value) ? value : NaN
    }
    case 9:
      return data.getFloat32(at, true)
    case 10:
      return data.getFloat64(at, true)
    default:
      return NaN
  }
}

/** Read scalar Extra Bytes descriptors. Vector and opaque fields keep their record widths. */
export function extraDimensions(bytes: Uint8Array, header: Pick<PointCloudHeader, 'pointFormat' | 'pointLength'>) {
  const dims: ExtraDimension[] = []
  let offset: number = LAS_POINT_LENGTHS[header.pointFormat]
  const decoder = new TextDecoder()
  for (const rec of pointCloudRecords(bytes)) {
    if (rec.user !== 'LASF_Spec' || rec.record !== 4) continue
    if (rec.data.length % 192 !== 0) return []
    const view = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength)
    for (let i = 0; i < rec.data.length; i += 192) {
      const kind = view.getUint8(i + 2)
      const options = view.getUint8(i + 3)
      if (kind > 30) return []
      const type = ((kind - 1) % 10) + 1
      const width = kind === 0 ? options : Math.ceil(kind / 10) * lengths[type]
      if (!width || offset + width > header.pointLength) return []
      if (kind > 0 && kind <= 10 && dims.length < 256) {
        const name = decoder
          .decode(rec.data.subarray(i + 4, i + 36))
          .split('\0')[0]
          .trim()
        const scale = options & 8 ? view.getFloat64(i + 112, true) : 1
        const shift = options & 16 ? view.getFloat64(i + 136, true) : 0
        // LAS stores floating NoData in a double slot, even for float32
        // returns. Match in the stored point precision before applying scale.
        const noData =
          options & 1 ? (type === 9 ? Math.fround(view.getFloat64(i + 40, true)) : raw(view, i + 40, type)) : undefined
        if (name && Number.isFinite(scale) && Number.isFinite(shift))
          dims.push({ name, offset, type, scale, shift, noData })
      }
      offset += width
    }
  }
  return dims
}

export function readExtra(data: DataView, at: number, dim: ExtraDimension) {
  const value = raw(data, at + dim.offset, dim.type)
  if (!Number.isFinite(value) || value === dim.noData) return NaN
  const scaled = value * dim.scale + dim.shift
  return Number.isFinite(scaled) ? scaled : NaN
}
