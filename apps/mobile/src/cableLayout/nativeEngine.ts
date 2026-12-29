/**
 * The cable-layout crate on the phone: the native module (`modules/cable-layout`) under the road
 * designer's own TypeScript (`../shared/cableLayout.ts`), with no copy of the codec.
 *
 * Two routes, the same bytes:
 *  - `nativeEngine` gives `CableLayoutEngine` the instance it expects of the WebAssembly (its
 *    `exports`), over the module's synchronous stepped functions, so the shared engine, its
 *    generator (`layoutSteps`) and their callers run unchanged. Synchronous calls run on the
 *    JavaScript thread, as the browser's run in its worker.
 *  - `searchLayout`, `analyzeLayout` and `coverLines` send one buffer and await one back
 *    (`cl_native_call`), run off the JavaScript thread.
 *
 * DOM-free and free of React Native imports, so the tests run it in Node over the WebAssembly.
 */
import type { CableLayoutNative } from '../../modules/cable-layout/src/types'
import {
  CableLayoutEngine,
  decodeCoverResult,
  decodeLayoutResult,
  encodeCoverInput,
  encodeLayoutInput,
  type CableCoverInput,
  type CableLayoutInput,
  type CableLayoutResult,
  type CoverLineResult,
  type LayoutToAnalyse,
} from '../shared/cableLayout'

/** `cl_native_call`'s operations (`CL_OP_*` in `cable_layout.h`). */
export const CABLE_OP = { search: 1, analyze: 2, cover: 3 } as const

/** A buffer's doubles as bytes, without copying. */
export const bytesOf = (doubles: Float64Array) => new Uint8Array(doubles.buffer, doubles.byteOffset, doubles.byteLength)

/** Bytes as doubles, copied into aligned memory (a reply's bytes promise no alignment). */
export function doublesOf(bytes: Uint8Array): Float64Array {
  if (bytes.byteLength % 8 !== 0) throw new Error('The cable-layout module answered with a partial double.')
  return new Float64Array(bytes.slice().buffer)
}

/**
 * What `CableLayoutEngine` reads of a WebAssembly instance, over the native module. The engine
 * writes an input at `cl_alloc`'s pointer in `memory.buffer` and reads a result at
 * `cl_result_ptr` once `cl_result_len` has answered; here `memory.buffer` is a JavaScript buffer
 * that holds the input being sent, then the result brought back.
 */
export function nativeInstance(native: CableLayoutNative): { readonly exports: object } {
  let buffer = new ArrayBuffer(0)
  const input = (ptr: number, len: number) => new Uint8Array(buffer, ptr, len * 8)
  const exports = {
    memory: {
      get buffer() {
        return buffer
      },
    },
    cl_alloc(len: number) {
      buffer = new ArrayBuffer(len * 8)
      return 0
    },
    cl_free() {},
    cl_begin: (ptr: number, len: number) => native.begin(input(ptr, len)),
    cl_step: (budget: number) => native.step(budget),
    cl_finish: () => native.finish(),
    cl_analyze: (ptr: number, len: number) => native.analyze(input(ptr, len)),
    cl_cover: (ptr: number, len: number) => native.cover(input(ptr, len)),
    cl_result_len() {
      const result = doublesOf(native.result())
      buffer = result.buffer as ArrayBuffer
      return result.length
    },
    cl_result_ptr: () => 0,
  }
  return { exports }
}

/** The shared engine over the native module. */
export const nativeEngine = (native: CableLayoutNative) => new CableLayoutEngine(nativeInstance(native))

/** One job off the JavaScript thread: the reply's doubles. */
export async function callRaw(native: CableLayoutNative, op: number, input: Float64Array): Promise<Float64Array> {
  return doublesOf(await native.call(op, bytesOf(input)))
}

/** A whole search, off the JavaScript thread. Throws `CableLayoutInputError` on refused input. */
export async function searchLayout(native: CableLayoutNative, input: CableLayoutInput): Promise<CableLayoutResult> {
  return decodeLayoutResult(await callRaw(native, CABLE_OP.search, encodeLayoutInput(input)))
}

/** A given layout analysed, off the JavaScript thread. */
export async function analyzeLayout(
  native: CableLayoutNative,
  input: CableLayoutInput,
  layout: LayoutToAnalyse,
): Promise<CableLayoutResult> {
  return decodeLayoutResult(await callRaw(native, CABLE_OP.analyze, encodeLayoutInput(input, layout)))
}

/** A batch of coverage lines, off the JavaScript thread. */
export async function coverLines(native: CableLayoutNative, input: CableCoverInput): Promise<CoverLineResult[]> {
  return decodeCoverResult(await callRaw(native, CABLE_OP.cover, encodeCoverInput(input)))
}
