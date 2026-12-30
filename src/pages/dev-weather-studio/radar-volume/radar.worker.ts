import { decodeLevel2, MAX_FILE_BYTES } from './decode'
import { gridReflectivity, stationGrid } from './grid'
import { BUCKET, findScans, MAX_FILES, scanSelection, type ScanReply, type ScanRequest } from './sources'
import type { RadarVolume } from './types'

const worker = self as unknown as {
  onmessage: (event: MessageEvent<ScanRequest>) => void
  postMessage: (reply: ScanReply, transfer?: Transferable[]) => void
}

async function download(key: string) {
  const response = await fetch(`${BUCKET}/${key}`, {
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) throw new Error(`Cannot download radar scan (HTTP ${response.status}).`)
  if (Number(response.headers.get('Content-Length')) > MAX_FILE_BYTES) throw new Error('Radar scan exceeds 96 MiB.')
  return response.blob()
}

worker.onmessage = async ({ data }) => {
  try {
    const items = 'files' in data ? data.files : await findScans(data.site, data.count, data.at)
    if (!items.length || items.length > MAX_FILES) throw new Error(`Select between 1 and ${MAX_FILES} Level II files.`)
    // Decode one volume at a time. Only the small regular grids leave the worker.
    const volumes: RadarVolume[] = []
    for (const [i, item] of items.entries()) {
      const position = `${i + 1} of ${items.length}`
      if (typeof item === 'string') worker.postMessage({ progress: `Downloading scan ${position}…` })
      const file = typeof item === 'string' ? await download(item) : item
      worker.postMessage({ progress: `Reading radar scan ${position}…` })
      const scan = await decodeLevel2(file, (mib) => {
        worker.postMessage({ progress: `Reading radar scan ${position} · ${mib} MiB decoded…` })
      })
      const volume = gridReflectivity(scan, stationGrid(scan.radar))
      if (typeof item === 'string') volume.sourceUrl = BUCKET + '/' + item
      volumes.push(volume)
    }
    const selection = scanSelection(volumes, 'site' in data ? data.site : undefined)
    worker.postMessage(
      { selection },
      volumes.flatMap(({ data, velocity }) => (velocity ? [data.buffer, velocity.data.buffer] : [data.buffer])),
    )
  } catch (error) {
    worker.postMessage({
      error: error instanceof Error ? error.message : 'Unable to read radar scans.',
    })
  }
}
