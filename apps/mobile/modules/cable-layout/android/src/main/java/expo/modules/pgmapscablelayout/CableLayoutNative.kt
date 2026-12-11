package expo.modules.pgmapscablelayout

/** The JNI glue (src/main/cpp/cable_layout_jni.c) over the cable-layout crate's C interface. */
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
