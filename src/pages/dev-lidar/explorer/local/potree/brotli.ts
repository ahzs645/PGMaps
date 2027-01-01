import { initSync, BrotliStreamResultCode, DecompressStream } from 'brotli-dec-wasm/web'
import wasmUrl from 'brotli-dec-wasm/web/bg.wasm?url&inline'

let initialized = false

/** Decode a single node only. A bad stream cannot grow a result beyond its declared layout. */
export function decompressNode(input: Uint8Array, expected: number) {
  // This is a build-time application asset, never an address from user metadata.
  if (!initialized) {
    const encoded = wasmUrl.split(',')[1]
    if (!encoded) throw Error('The bundled Brotli decoder is unavailable.')
    initSync({ module: Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)) })
    initialized = true
  }
  const stream = new DecompressStream()
  const output = new Uint8Array(expected)
  const chunk = 64 * 1024
  let consumed = 0,
    written = 0
  try {
    // Limit both input and output per call, including the final one-byte overrun probe.
    // A valid call must fill an input or output chunk, or finish.
    const calls = Math.ceil(input.length / chunk) + Math.ceil(expected / chunk) + 1
    for (let step = 0; step < calls; step++) {
      const end = Math.min(consumed + chunk, input.length)
      const result = stream.decompress(input.subarray(consumed, end), Math.min(chunk, expected - written + 1))
      try {
        const { buf, code, input_offset: used } = result
        if (used > end - consumed || written + buf.length > expected) break
        output.set(buf, written)
        consumed += used
        written += buf.length
        if (code === BrotliStreamResultCode.ResultSuccess) {
          if (written === expected && consumed === input.length) return output
          break
        }
        if (code === BrotliStreamResultCode.NeedsMoreInput) {
          if (consumed !== end || end === input.length) break
        } else if (code !== BrotliStreamResultCode.NeedsMoreOutput || !buf.length) break
      } finally {
        result.free()
      }
    }
  } catch {
    throw Error('Invalid Brotli stream in Potree node.')
  } finally {
    stream.free()
  }
  throw Error('Truncated Brotli stream or unexpected Potree node length.')
}
