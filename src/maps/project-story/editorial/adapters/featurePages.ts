import { featureQueryUrl, type FeatureLayerPlan } from './arcgisWebMap'
import { readFeaturePages } from './featurePageReader'
/** First pixels promptly, then at most three pages in flight per visible layer. */
export async function loadFeaturePages(
  plan: FeatureLayerPlan,
  bounds: [number, number, number, number],
  resolution: number,
  signal: AbortSignal,
  publish: (features: GeoJSON.Feature[]) => void,
  request: typeof fetch = fetch,
) {
  return readFeaturePages({
    signal,
    publish,
    concurrency: 3,
    request: async (offset) => {
      const response = await request(featureQueryUrl(plan, bounds, offset, resolution), { signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    },
  })
}
