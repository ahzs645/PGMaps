import ExpoModulesCore
import Foundation

/// The cable-layout engine over its C interface (`native/pgmaps_cable_layout.h`): the browser's
/// `cable_layout.wasm`, translated to C by wasm2c. `call` runs one job on its own instance on a
/// background queue, so calls run at the same time; the stepped functions are the browser worker's
/// interface, synchronous, on one shared instance (`src/cableLayout/nativeEngine.ts`). A trap in
/// the WebAssembly comes back as an exception, never a crash.
public final class CableLayoutModule: Module {
  private let queue = DispatchQueue(label: "pgmaps.cable-layout", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("PGMapsCableLayout")

    Function("format") { () throws -> Double in
      var version = 0.0
      try check(pcl_format(&version))
      return version
    }

    AsyncFunction("call") { (op: Int, input: Data) throws -> Data in
      try withDoubles(input) { doubles in
        var reply: UnsafeMutablePointer<Double>?
        var length = 0
        let status = pcl_call(UInt32(clamping: op), doubles.baseAddress, doubles.count, &reply, &length)
        defer { free(reply) }
        if status == PCL_UNKNOWN_OP { throw UnknownOpException(op) }
        try check(status)
        return replyData(reply, length)
      }
    }.runOnQueue(queue)

    Function("begin") { (input: Data) throws -> Double in
      try withDoubles(input) { doubles in
        var spans = 0.0
        try check(pcl_begin(doubles.baseAddress, doubles.count, &spans))
        return spans
      }
    }
    Function("step") { (budget: Int) throws -> Double in
      var share = 0.0
      try check(pcl_step(UInt32(clamping: budget), &share))
      return share
    }
    Function("finish") { () throws -> Int in
      var length = 0
      try check(pcl_finish(&length))
      return length
    }
    Function("analyze") { (input: Data) throws -> Int in
      try withDoubles(input) { doubles in
        var length = 0
        try check(pcl_analyze(doubles.baseAddress, doubles.count, &length))
        return length
      }
    }
    Function("cover") { (input: Data) throws -> Int in
      try withDoubles(input) { doubles in
        var length = 0
        try check(pcl_cover(doubles.baseAddress, doubles.count, &length))
        return length
      }
    }
    Function("result") { () throws -> Data in
      var reply: UnsafeMutablePointer<Double>?
      var length = 0
      let status = pcl_result(&reply, &length)
      defer { free(reply) }
      try check(status)
      return replyData(reply, length)
    }
  }
}

private func replyData(_ reply: UnsafeMutablePointer<Double>?, _ length: Int) -> Data {
  guard let reply, length > 0 else { return Data() }
  return Data(bytes: reply, count: length * MemoryLayout<Double>.size)
}

/// Throws for any status but `PCL_OK`, naming the trap when the WebAssembly trapped.
private func check(_ status: Int32) throws {
  switch status {
  case PCL_OK:
    return
  case PCL_TRAP:
    throw TrapException(String(cString: pcl_trap_text()))
  case PCL_OUT_OF_MEMORY:
    throw OutOfMemoryException()
  default:
    throw StatusException(Int(status))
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

private final class NotDoublesException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "The input is \(param) bytes, not a whole number of doubles"
  }
}

private final class UnknownOpException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "Unknown cable-layout operation \(param)"
  }
}

private final class TrapException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "The cable-layout engine trapped: \(param)"
  }
}

private final class OutOfMemoryException: Exception, @unchecked Sendable {
  override var reason: String {
    "The cable-layout engine ran out of memory"
  }
}

private final class StatusException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "The cable-layout engine failed with status \(param)"
  }
}
