/**
 * What the native module offers JavaScript (`ios/CableLayoutModule.swift`,
 * `android/.../CableLayoutModule.kt`). Byte buffers hold IEEE 754 doubles in the machine's order
 * (little-endian on every phone), the codec's layout (`crates/cable-layout/src/codec.rs`).
 */
export interface CableLayoutNative {
  /** The codec's format version (`cl_native_format`). */
  format(): number
  /**
   * One job, off the JavaScript thread (`cl_native_call`): op 1 a whole search, 2 an analysis,
   * 3 a coverage batch. Resolves to the reply's bytes; refused input is a reply too.
   */
  call(op: number, input: Uint8Array): Promise<Uint8Array>
  /** The stepped interface, synchronous on the JavaScript thread, as the browser's worker uses it. */
  begin(input: Uint8Array): number
  step(budget: number): number
  finish(): number
  analyze(input: Uint8Array): number
  cover(input: Uint8Array): number
  /** The last result's bytes (`cl_result_ptr`, `cl_result_len`). */
  result(): Uint8Array
}
