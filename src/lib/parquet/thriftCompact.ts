/**
 * A reader for Apache Thrift's compact protocol, enough for Parquet's footer, page headers and page
 * indexes. It returns each struct as a map from field id to value, so a caller names only the
 * fields it reads. Written for PGMaps from the protocol's specification
 * (https://github.com/apache/thrift/blob/master/doc/specs/thrift-compact-protocol.md). Pure: no DOM
 * or network access.
 */

/** A decoded struct: field id → value. */
export type ThriftStruct = Map<number, ThriftValue>
export type ThriftValue = number | boolean | Uint8Array | ThriftValue[] | ThriftStruct

const T_BOOL_TRUE = 1,
  T_BOOL_FALSE = 2,
  T_BYTE = 3,
  T_I16 = 4,
  T_I32 = 5,
  T_I64 = 6,
  T_DOUBLE = 7,
  T_BINARY = 8,
  T_LIST = 9,
  T_SET = 10,
  T_MAP = 11,
  T_STRUCT = 12

export class ThriftReader {
  pos: number
  constructor(
    readonly bytes: Uint8Array,
    start = 0,
  ) {
    this.pos = start
  }

  private byte(): number {
    if (this.pos >= this.bytes.length) throw Error('Thrift data ended early.')
    return this.bytes[this.pos++]
  }

  /** An unsigned varint as a number (exact below 2^53, which every Parquet offset and count is). */
  varint(): number {
    let result = 0,
      scale = 1
    for (;;) {
      const b = this.byte()
      result += (b & 0x7f) * scale
      if (!(b & 0x80)) return result
      scale *= 128
      if (scale > 2 ** 63) throw Error('Thrift varint is too long.')
    }
  }

  /** A zigzag varint (i16, i32, i64). */
  zigzag(): number {
    const n = this.varint()
    // n is even for non-negative values: (n >>> 1) ^ -(n & 1) without 32-bit truncation.
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2
  }

  private value(type: number): ThriftValue {
    switch (type) {
      case T_BOOL_TRUE:
        return true
      case T_BOOL_FALSE:
        return false
      case T_BYTE: {
        const b = this.byte()
        return b > 127 ? b - 256 : b
      }
      case T_I16:
      case T_I32:
      case T_I64:
        return this.zigzag()
      case T_DOUBLE: {
        if (this.pos + 8 > this.bytes.length) throw Error('Thrift data ended early.')
        const v = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, 8).getFloat64(0, true)
        this.pos += 8
        return v
      }
      case T_BINARY: {
        const length = this.varint()
        if (this.pos + length > this.bytes.length) throw Error('Thrift data ended early.')
        const out = this.bytes.subarray(this.pos, this.pos + length)
        this.pos += length
        return out
      }
      case T_LIST:
      case T_SET:
        return this.list()
      case T_MAP:
        return this.map()
      case T_STRUCT:
        return this.struct()
      default:
        throw Error(`Unknown Thrift type ${type}.`)
    }
  }

  private list(): ThriftValue[] {
    const header = this.byte()
    let size = header >> 4
    const type = header & 0x0f
    if (size === 15) size = this.varint()
    const out: ThriftValue[] = []
    for (let i = 0; i < size; i++) {
      // In a list a boolean is a whole byte: 1 true, anything else false.
      if (type === T_BOOL_TRUE || type === T_BOOL_FALSE) out.push(this.byte() === 1)
      else out.push(this.value(type))
    }
    return out
  }

  private map(): ThriftValue[] {
    const size = this.varint()
    if (size === 0) return []
    const types = this.byte()
    const out: ThriftValue[] = []
    for (let i = 0; i < size; i++) out.push([this.value(types >> 4), this.value(types & 0x0f)])
    return out
  }

  struct(): ThriftStruct {
    const out: ThriftStruct = new Map()
    let id = 0
    for (;;) {
      const header = this.byte()
      if (header === 0) return out
      const delta = header >> 4
      const type = header & 0x0f
      id = delta === 0 ? this.zigzag() : id + delta
      out.set(id, this.value(type))
    }
  }
}

/** Reads one struct from `bytes` at `start`; returns it and where it ended. */
export function readThriftStruct(bytes: Uint8Array, start = 0): { struct: ThriftStruct; end: number } {
  const reader = new ThriftReader(bytes, start)
  const struct = reader.struct()
  return { struct, end: reader.pos }
}

export const tNumber = (s: ThriftStruct, id: number): number | undefined => {
  const v = s.get(id)
  return typeof v === 'number' ? v : undefined
}
export const tStruct = (s: ThriftStruct, id: number): ThriftStruct | undefined => {
  const v = s.get(id)
  return v instanceof Map ? v : undefined
}
export const tList = (s: ThriftStruct, id: number): ThriftValue[] => {
  const v = s.get(id)
  return Array.isArray(v) ? v : []
}
export const tBytes = (s: ThriftStruct, id: number): Uint8Array | undefined => {
  const v = s.get(id)
  return v instanceof Uint8Array ? v : undefined
}
export const tString = (s: ThriftStruct, id: number): string | undefined => {
  const v = tBytes(s, id)
  return v ? new TextDecoder().decode(v) : undefined
}
