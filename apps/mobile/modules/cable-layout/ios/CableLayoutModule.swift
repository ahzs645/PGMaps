import ExpoModulesCore
import Foundation

/// The cable-layout crate over its C interface (`cable_layout.h`). `call` runs one job on a
/// background queue and touches no shared state (`cl_native_call`); the stepped functions are the
/// browser worker's interface, synchronous, for `CableLayoutEngine` (`src/cableLayout/native.ts`).
public final class CableLayoutModule: Module {
  private let queue = DispatchQueue(label: "pgmaps.cable-layout", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("PGMapsCableLayout")

    Function("format") { () -> Double in
      cl_native_format()
    }

    AsyncFunction("call") { (op: Int, input: Data) throws -> Data in
      try withDoubles(input) { doubles in
        var length = 0
        guard let reply = cl_native_call(UInt32(clamping: op), doubles.baseAddress, doubles.count, &length) else {
          throw UnknownOpException(op)
        }
        defer { cl_native_free(reply, length) }
        return Data(bytes: reply, count: length * MemoryLayout<Double>.size)
      }
    }.runOnQueue(queue)

    Function("begin") { (input: Data) throws -> Double in
      try withDoubles(input) { cl_begin($0.baseAddress, $0.count) }
    }
    Function("step") { (budget: Int) -> Double in
      cl_step(UInt32(clamping: budget))
    }
    Function("finish") { () -> Int in
      Int(cl_finish())
    }
    Function("analyze") { (input: Data) throws -> Int in
      try withDoubles(input) { Int(cl_analyze($0.baseAddress, $0.count)) }
    }
    Function("cover") { (input: Data) throws -> Int in
      try withDoubles(input) { Int(cl_cover($0.baseAddress, $0.count)) }
    }
    Function("result") { () -> Data in
      let count = cl_result_len()
      guard count > 0, let ptr = cl_result_ptr() else { return Data() }
      return Data(bytes: ptr, count: count * MemoryLayout<Double>.size)
    }
  }
}

/// The bytes as doubles, copied into aligned memory (a `Data` holds no alignment promise).
private func withDoubles<T>(_ bytes: Data, _ body: (UnsafeBufferPointer<Double>) throws -> T) throws -> T {
  guard bytes.count % MemoryLayout<Double>.size == 0 else {
    throw NotDoublesException(bytes.count)
  }
  var doubles = [Double](repeating: 0, count: bytes.count / MemoryLayout<Double>.size)
  _ = doubles.withUnsafeMutableBytes { bytes.copyBytes(to: $0) }
  return try doubles.withUnsafeBufferPointer(body)
}

private final class NotDoublesException: GenericException<Int> {
  override var reason: String {
    "The input is \(param) bytes, not a whole number of doubles"
  }
}

private final class UnknownOpException: GenericException<Int> {
  override var reason: String {
    "Unknown cable-layout operation \(param)"
  }
}
