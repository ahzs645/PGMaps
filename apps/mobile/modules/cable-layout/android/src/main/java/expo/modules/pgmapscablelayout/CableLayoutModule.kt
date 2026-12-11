package expo.modules.pgmapscablelayout

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The cable-layout crate over its C interface. `call` is an async function, run off the JavaScript
 * thread, and touches no shared state (`cl_native_call`); the stepped functions are the browser
 * worker's interface, synchronous, for `CableLayoutEngine` (`src/cableLayout/native.ts`).
 */
class CableLayoutModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PGMapsCableLayout")

    Function("format") { CableLayoutNative.format() }

    AsyncFunction("call") { op: Int, input: ByteArray -> CableLayoutNative.call(op, input) }

    Function("begin") { input: ByteArray -> CableLayoutNative.begin(input) }
    Function("step") { budget: Int -> CableLayoutNative.step(budget) }
    Function("finish") { CableLayoutNative.finish().toDouble() }
    Function("analyze") { input: ByteArray -> CableLayoutNative.analyze(input).toDouble() }
    Function("cover") { input: ByteArray -> CableLayoutNative.cover(input).toDouble() }
    Function("result") { CableLayoutNative.result() }
  }
}
