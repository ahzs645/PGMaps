import type { ProjectStoryLayerDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import manifest from './observationTiles.generated.json'

export type ObservationTiles = { pmtilesUrl: string; sourceLayer: string; count: number; bytes: number }
export const observationZoomHint = 'Wide views sample observations. Zoom in for all points.'
const snapshots = new Map(Object.entries(manifest))

// Resolve by original source so older stories, offline copies and both clients
// agree on the data. Never use an archive URL supplied by an imported story.
export function observationArchive(layer: ProjectStoryLayerDef) {
  const snapshot = snapshots.get(layer.data)
  if (!snapshot || layer.geometry !== 'point' || layer.attributes || (layer.format && layer.format !== 'geojson'))
    return
  const keys = [
    layer.idProperty,
    layer.labelProperty,
    layer.selectionTitleProperty,
    layer.selectionDetailProperty,
    layer.category?.property,
  ]
  if (keys.some((key) => key && !snapshot.fields.includes(key))) return
  return { path: '/project-tiles/' + snapshot.file, count: snapshot.count, bytes: snapshot.bytes }
}

// A site can be older than its app or serve an HTML fallback for missing files.
// Only switch transports after confirming byte-range support and PMTiles v3.
export async function probeObservationTiles(
  archive: NonNullable<ReturnType<typeof observationArchive>>,
  pmtilesUrl: string,
  signal: AbortSignal,
): Promise<ObservationTiles | undefined> {
  if (signal.aborted) throw Error('Cancelled')
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort)
  const timeout = setTimeout(abort, 2500)
  try {
    const response = await fetch(pmtilesUrl, { headers: { Range: 'bytes=0-7' }, signal: controller.signal })
    if (response.status !== 206) return
    const header = new Uint8Array(await response.arrayBuffer())
    if (header.length === 8 && String.fromCharCode(...header) === 'PMTiles\x03')
      return { pmtilesUrl, count: archive.count, bytes: archive.bytes, sourceLayer: 'observations' }
  } catch {
    // Recover via the same GeoJSON reader used for offline downloads.
    if (signal.aborted) throw Error('Cancelled')
  } finally {
    abort()
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
