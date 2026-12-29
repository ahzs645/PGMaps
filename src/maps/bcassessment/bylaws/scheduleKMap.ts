import { fetchJson } from '@/lib/fetchJson'
import publishedMapUrl from '../../../../packages/legal-rules/spatial/prince-george-schedule-k.geojson.gz?url'

export function scheduleKMap<T>(signal: AbortSignal) {
  return fetchJson<T>(publishedMapUrl, signal)
}
