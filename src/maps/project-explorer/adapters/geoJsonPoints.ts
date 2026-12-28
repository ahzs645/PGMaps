import { fetchJson } from '@/lib/fetchJson'
import { normalizeGeoJsonPoints } from './normalizeGeoJsonPoints'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'
export { normalizeGeoJsonPoints }
type ExplorerData = ProjectMapExplorerWorkspaceDef['data']
export async function loadGeoJsonPoints(
  data: Extract<ExplorerData, { adapter: 'geojson-points-v1' }>,
  signal: AbortSignal,
) {
  const collection = await fetchJson<Parameters<typeof normalizeGeoJsonPoints>[0]>(data.url, signal)
  return normalizeGeoJsonPoints(collection, data.categories)
}
