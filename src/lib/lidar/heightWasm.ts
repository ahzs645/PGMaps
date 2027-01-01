import type { HeightBatch, HeightFactory } from './tileChm'

// Keep in sync with the linker limit in scripts/lidar/height-bench/build.mjs.
export const HEIGHT_MEMORY_BYTES = 448 * 1024 * 1024
const OVERHEAD = 2 * 1024 * 1024 // module, stack and allocator
const BATCH_POINTS = 16384

interface Kernel {
  memory: WebAssembly.Memory
  prepare: (vertices: number, edges: number, queries: number) => void
  address: (field: number) => number
  normalize: HeightBatch['normalize']
}

/** Reuse the compiled module across tiles, never the previous tile's linear memory.
 * A successful call takes ownership of the worker's private mesh buffers. */
export function heightFactory(module: WebAssembly.Module, limit = HEIGHT_MEMORY_BYTES): HeightFactory {
  return ({ xy, z, triangles, halfedges }) => {
    const bytes = xy.byteLength + z.byteLength + triangles.byteLength + halfedges.byteLength
    if (bytes + BATCH_POINTS * 32 + OVERHEAD > limit) return 'memory-limit'
    let batch: HeightBatch
    try {
      const w = new WebAssembly.Instance(module).exports as unknown as Kernel
      w.prepare(z.length, triangles.length, BATCH_POINTS)
      // Creating any view before the final allocation risks detaching it on grow.
      const { buffer } = w.memory
      if (buffer.byteLength > limit) return 'memory-limit'
      batch = {
        xy: new Float64Array(buffer, w.address(0), xy.length),
        z: new Float64Array(buffer, w.address(1), z.length),
        triangles: new Uint32Array(buffer, w.address(2), triangles.length),
        halfedges: new Int32Array(buffer, w.address(3), halfedges.length),
        xyz: new Float64Array(buffer, w.address(4), BATCH_POINTS * 3),
        heights: new Float64Array(buffer, w.address(5), BATCH_POINTS),
        cursor: new Uint32Array(buffer, w.address(6), 2),
        normalize: w.normalize,
      }
      batch.xy.set(xy)
      batch.z.set(z)
      batch.triangles.set(triangles)
      batch.halfedges.set(halfedges)
    } catch {
      // Keep the original triangulation untouched if the allocation fails.
      return 'setup-failed'
    }
    // Release the old backing stores only once every view is ready for both
    // engines. Otherwise concurrent workers retain two meshes until the next GC.
    // Browsers without ArrayBuffer.transfer collect the old arrays as usual.
    for (const { buffer } of [xy, z, triangles, halfedges]) {
      if (!buffer.byteLength || !('transfer' in buffer) || typeof buffer.transfer !== 'function') continue
      try {
        buffer.transfer(0)
      } catch {
        // Non-detachable stores can be left to GC. The new mesh is complete.
      }
    }
    return batch
  }
}

export async function loadHeightFactory(url: string): Promise<HeightFactory> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout?.(10000) })
    if (!response.ok) throw Error('Height module unavailable')
    return heightFactory(await WebAssembly.compile(await response.arrayBuffer()))
  } catch {
    return () => 'unavailable'
  }
}
