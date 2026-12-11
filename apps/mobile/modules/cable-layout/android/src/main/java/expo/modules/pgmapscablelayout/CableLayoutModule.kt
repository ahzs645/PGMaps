package expo.modules.pgmapscablelayout

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The cable-layout engine over its C interface (`native/pgmaps_cable_layout.h`: the browser's
 * `cable_layout.wasm`, translated to C by wasm2c). `call` is an async function, run off the
 * JavaScript thread on an instance of its own (`pcl_call`); the stepped functions are the browser
 * worker's interface, synchronous, on one shared instance, for `CableLayoutEngine`
 * (`src/cableLayout/nativeEngine.ts`). A trap in the WebAssembly is thrown, never a crash.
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
