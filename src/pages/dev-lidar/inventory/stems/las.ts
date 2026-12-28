import { inspectLas } from '@/lib/lidar/lasInspect'
import { planLargeLaz, type ChunkedFile } from '@/lib/lidar/largeLaz'
import { decodeBatch, newScratch } from '@/lib/lidar/largeLazDecode'
import type { LazPerf } from 'laz-perf'
import { fitStem, type Sample } from './sections'

/** A matched, isolated, already height-normalised stem. Never infer its ground
 * from the lowest point or associate an arbitrary tile with the active crown. */
export async function scanLas(file: ChunkedFile, decoder: () => Promise<LazPerf>) {
  const plan = await planLargeLaz(file, await inspectLas(file))
  const { header: h } = plan
  if (h.points > 2_000_000 || h.pointLength > 512 || h.max[0] - h.min[0] > 20 || h.max[1] - h.min[1] > 20)
    throw Error('Crop to a single normalized stem up to 20 m across and two million points.')
  if (
    h.epsg === 4326 ||
    h.min[2] < -10 ||
    h.max[2] > 200 ||
    !h.scale.every((x) => x > 0 && Number.isFinite(x)) ||
    !h.offset.every(Number.isFinite)
  )
    throw Error('Use east and north in metres with Z as height above the stem base.')
  const module = h.compressed ? await decoder() : null
  const scratch = newScratch(),
    points: Sample[] = [],
    seen = new Set<string>()
  try {
    for (const chunk of plan.chunks) {
      if (chunk.points * h.pointLength > 64_000_000) throw Error('Repack the isolated stem with smaller chunks.')
      const { records, count } = await decodeBatch(
        module,
        {
          compressed: h.compressed,
          format: h.pointFormat,
          length: h.pointLength,
          scale: h.scale,
          offset: h.offset,
          chunks: [chunk],
          selection: { kind: 'overview', stride: 1 },
        },
        async (c) => new Uint8Array(await file.slice(c.start, c.start + c.bytes).arrayBuffer()),
        scratch,
      )
      const view = new DataView(records.buffer, records.byteOffset, records.byteLength)
      for (let i = 0; i < count; i++) {
        const at = i * h.pointLength
        const legacy = h.pointFormat < 6
        const flags = view.getUint8(at + 15)
        const classification = legacy ? flags & 31 : view.getUint8(at + 16)
        if (flags & (legacy ? 128 : 4) || [2, 7, 18].includes(classification)) continue
        const metric = (k: number) => view.getInt32(at + 4 * k, true) * h.scale[k] + h.offset[k]
        const z = metric(2)
        if (z < 0.9 || z > 6.1) continue
        const point: Sample = [metric(0), metric(1), z]
        const key = point.join(',')
        if (seen.has(key)) continue
        if (points.length >= 300000) throw Error('Use at most 300,000 distinct lower-stem samples per import.')
        seen.add(key)
        points.push(point)
      }
    }
  } finally {
    if (scratch.input) module?._free(scratch.input)
    if (scratch.output) module?._free(scratch.output)
  }
  if (!points.length) throw Error('No eligible returns at 0.9–6.1 m. Check height normalization and point classes.')
  return fitStem(points, 'Matched scan')
}
