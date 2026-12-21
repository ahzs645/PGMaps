import Foundation
import zlib

enum MapGzip {
  private static let limit = 192 * 1024 * 1024
  private static let chunk = 128 * 1024

  // Climate tiles are band-major. Only retain requested bands, even for the
  // seasonal product whose full tile is much larger than the block cache.
  static func decode(_ input: Data, stride: Int, bands: Int, keep: [Int]) throws -> Data {
    let invalid = NSError(domain: "PGMapsMapData", code: 1, userInfo: [
      NSLocalizedDescriptionKey: "Invalid or oversized compressed map data."
    ])
    let projected = stride != 0
    guard !input.isEmpty, input.count <= limit,
          stride >= 0, bands >= 0, bands <= 65536, stride <= limit / max(bands, 1),
          !projected || (bands > 0 && !keep.isEmpty && keep.count <= bands &&
            keep.count <= (24 * 1024 * 1024) / stride &&
            keep.allSatisfy({ $0 >= 0 && $0 < bands }) &&
            zip(keep, keep.dropFirst()).allSatisfy({ $0 < $1 })) else { throw invalid }

    let expected = projected ? stride * bands : limit
    return try input.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Data in
      var stream = z_stream()
      stream.next_in = UnsafeMutablePointer(mutating: raw.bindMemory(to: UInt8.self).baseAddress)
      stream.avail_in = uInt(input.count)
      guard inflateInit2_(&stream, MAX_WBITS + 16, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else {
        throw invalid
      }
      defer { inflateEnd(&stream) }
      var offset = 0, cursor = 0
      var output = Data()
      var buffer = [UInt8](repeating: 0, count: chunk)
      while true {
        let status = buffer.withUnsafeMutableBufferPointer { bytes -> Int32 in
          stream.next_out = bytes.baseAddress
          stream.avail_out = uInt(bytes.count)
          return inflate(&stream, Z_NO_FLUSH)
        }
        let count = chunk - Int(stream.avail_out)
        guard (status == Z_OK || status == Z_STREAM_END), offset + count <= expected else { throw invalid }
        if projected {
          while cursor < keep.count {
            let start = keep[cursor] * stride
            let lo = max(offset, start), hi = min(offset + count, start + stride)
            if lo < hi { output.append(contentsOf: buffer[(lo - offset)..<(hi - offset)]) }
            if offset + count < start + stride { break }
            cursor += 1
          }
        } else {
          output.append(buffer, count: count)
        }
        offset += count
        if status == Z_STREAM_END {
          if stream.avail_in == 0 { break }
          guard inflateReset(&stream) == Z_OK else { throw invalid }
        }
      }
      if projected && (offset != expected || cursor != keep.count) { throw invalid }
      return output
    }
  }
}
