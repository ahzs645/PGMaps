import type { RadarVolume } from './types'

interface ReliefGrid {
  bounds: number[]
  width: number
  height: number
  rangeMetres: number[]
}

// The NOAA ETOPO surface includes bathymetry. Show the water surface instead.
// Elevation planes start in the northwest, unlike the south-first radar volumes.
async function loadRelief(url: string, grid: ReliefGrid): Promise<RadarVolume['terrain']> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok || !response.body) return
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const view = new DataView(await new Response(stream).arrayBuffer())
    const size = grid.width * grid.height
    if (view.byteLength !== size * 2) return
    const metres = new Float32Array(size)
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < size; i++) {
      const value = view.getInt16(i * 2, true)
      low = Math.min(low, value)
      high = Math.max(high, value)
      metres[i] = Math.max(0, value)
    }
    if (low !== grid.rangeMetres[0] || high !== grid.rangeMetres[1]) return
    return { width: grid.width, height: grid.height, metres }
  } catch {
    // Missing or damaged relief must not prevent radar playback.
    return undefined
  }
}

/** Share a single terrain array only among scans covering the exact same footprint. */
export async function withRelief(scans: Promise<RadarVolume[]>, url: string, grid: ReliefGrid): Promise<RadarVolume[]> {
  const [frames, terrain] = await Promise.all([scans, loadRelief(url, grid)])
  if (!terrain || frames.some((frame) => frame.bounds.some((v, i) => v !== grid.bounds[i]))) return frames
  return frames.map((frame) => ({ ...frame, terrain }))
}
