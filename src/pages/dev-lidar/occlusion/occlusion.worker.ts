import init, * as api from '../../../../crates/lidar-occlusion/pkg/lidar.js'
import wasm from '../../../../crates/lidar-occlusion/pkg/lidar_bg.wasm?url'
import { run } from '../../../../crates/lidar-occlusion/web/analyze.mjs'
import { inspectLas } from '@/lib/lidar/lasInspect'
import { maxBytes, maxPoints, type Reply, type Request } from './plot'

async function readPlot(file: File) {
  if (file.size > maxBytes)
    throw Error(
      'Use a plot up to 32 MiB and 500,000 returns. If Import & data shows an overview, zoom in and choose Full detail for this view. Otherwise crop the original file without thinning.',
    )
  const header = await inspectLas(file)
  if (header.copc) throw Error('Use an ordinary LAS or LAZ crop with intact pulses. COPC streams are not supported.')
  if (header.points > maxPoints)
    throw Error('Crop the plot to 500,000 returns or fewer. Keep all echoes within the crop.')
  if (header.epsg === 4326 || header.epsg === 4269)
    throw Error('Project the scan into metre coordinates before tracing pulses.')
  return new Uint8Array(await file.arrayBuffer())
}

self.onmessage = async ({ data: { file, size, seconds } }: MessageEvent<Request>) => {
  try {
    const bytes = file ? await readPlot(file) : null
    await init({ module_or_path: wasm })
    const plot = run(api, bytes, size, seconds)
    self.postMessage({ plot } satisfies Reply, { transfer: [plot.track.buffer, plot.beams.buffer, plot.cells.buffer] })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) } satisfies Reply)
  }
}
