package expo.modules.pgmapscablelayout

/**
 * The JNI glue (src/main/cpp/cable_layout_jni.c) over the cable-layout engine's C interface
 * (native/pgmaps_cable_layout.h, the wasm2c translation of cable_layout.wasm). Each function throws
 * on a failure, a trap in the WebAssembly included.
 */
internal object CableLayoutNative {
  init {
    System.loadLibrary("pgmaps_cable_layout")
  }

  @JvmStatic external fun format(): Double
  @JvmStatic external fun call(op: Int, input: ByteArray): ByteArray
  @JvmStatic external fun begin(input: ByteArray): Double
  @JvmStatic external fun step(budget: Int): Double
  @JvmStatic external fun finish(): Long
  @JvmStatic external fun analyze(input: ByteArray): Long
  @JvmStatic external fun cover(input: ByteArray): Long
  @JvmStatic external fun result(): ByteArray
}
