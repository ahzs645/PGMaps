import type { LazPerf } from 'laz-perf'
import { LAZ_BATCH_POINTS, supportsLazBatch, type LargeLazPlan } from './largeLaz'
import type { PointDecoder } from './tileChm'

interface Kernel {
  memory: WebAssembly.Memory
  input(): number
  output(): number
  decode(bytes: number, points: number): number
}

async function loadKernel(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout?.(10000) })
    if (!response.ok) return null
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
    const w = instance.exports as unknown as Kernel
    return { w, input: w.input(), output: w.output() }
  } catch {
    return null
  }
}

/** Cache one pair of reusable buffers per worker. Each invocation gets its own counters.
 * The no-argument form is for readers that need complete LAS records. */
export function pointDecoderFactory(createLaz: () => Promise<LazPerf>, url: string) {
  let loaded: ReturnType<typeof loadKernel> | undefined
  let full: Promise<LazPerf> | undefined
  const fallback = () => (full ??= createLaz())
  function create(): Promise<LazPerf>
  function create(plan: LargeLazPlan): Promise<PointDecoder>
  async function create(plan?: LargeLazPlan): Promise<PointDecoder> {
    if (!plan || !supportsLazBatch(plan)) return fallback()
    const kernel = await (loaded ??= loadKernel(url))
    if (!kernel) return fallback()
    const { w, input, output } = kernel
    let failed = false
    const decoder = {
      fallback,
      batchCalls: 0,
      batchPoints: 0,
      decodeXYZ(bytes: Uint8Array, points: number) {
        if (failed || bytes.length > 4 * 1024 * 1024 || points > LAZ_BATCH_POINTS || points <= 0) return null
        try {
          new Uint8Array(w.memory.buffer, input, bytes.length).set(bytes)
          if (w.decode(bytes.length, points) !== points) throw Error('Incomplete LAZ batch')
          // A decode can grow memory. Always acquire the view after it returns.
          const rows = new Int32Array(w.memory.buffer, output, 4 * points)
          decoder.batchCalls++
          decoder.batchPoints += points
          return rows
        } catch {
          // No row has been delivered. Retry this same chunk with laz-perf
          // and never call a possibly trapped instance again.
          failed = true
          loaded = Promise.resolve(null)
          return null
        }
      },
    }
    return decoder
  }
  return create
}
